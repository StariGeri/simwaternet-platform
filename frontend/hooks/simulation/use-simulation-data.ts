'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import {
  CityNetwork,
  Junction,
  Pipe,
  SimulationData,
  SimulationDayData,
  SimulationRun,
  Sink,
} from '@/types/simulation';
import { getSimulationDay, getSimulationRun } from '@/server/simulation';
import { hourKey, runDates, toDayData } from '@/lib/simulation-adapter';
import { followJob } from '@/lib/follow-job';
import { readFromServer } from '@/lib/server-read';
import { useToast } from '@/hooks/use-toast';

// A day of a mid-sized city is a few megabytes once joined with the network,
// so only the days around the current one are kept in memory.
const MAX_DAYS_IN_MEMORY = 5;
// Load the next day ahead of time once playback is this far into the current one.
const PREFETCH_FROM_HOUR = 12;

interface State {
  /** The run that is being awaited or shown. */
  run: SimulationRun | null;
  /** Loaded days of that run, by date. */
  days: SimulationData;
  /** The run on screen is waited for, or its results are being loaded. */
  isLoading: boolean;
  error: string | null;
  currentDate: string | null;
  currentHour: number;
  isPlaying: boolean;
  selectedComponent: Junction | Pipe | Sink | null;
  selectedComponentType: 'junction' | 'pipe' | 'sink' | null;
}

const EMPTY: State = {
  run: null,
  days: {},
  isLoading: false,
  error: null,
  currentDate: null,
  currentHour: 0,
  isPlaying: false,
  selectedComponent: null,
  selectedComponentType: null,
};

/**
 * Add a loaded day. When too many days are held, the new day and the one on
 * screen stay, and of the rest the ones closest to the new day.
 */
function withDay(days: SimulationData, date: string, day: SimulationDayData, onScreen: string | null): SimulationData {
  const next = { ...days, [date]: day };
  const dates = Object.keys(next);
  if (dates.length <= MAX_DAYS_IN_MEMORY) return next;

  const rank = (d: string) => {
    if (d === date) return -2;
    if (d === onScreen) return -1;
    return Math.abs(Date.parse(d) - Date.parse(date));
  };
  const kept = dates.sort((a, b) => rank(a) - rank(b)).slice(0, MAX_DAYS_IN_MEMORY);
  return Object.fromEntries(kept.map((d) => [d, next[d]]));
}

export const useSimulationData = () => {
  const { toast } = useToast();
  const [state, setState] = useState<State>(EMPTY);

  // Everything asynchronous belongs to a session. Starting or opening another
  // run, or resetting, begins a new session and orphans whatever is in flight.
  const session = useRef(0);
  const network = useRef<CityNetwork | null>(null);
  const loadingDays = useRef(new Map<string, Promise<SimulationDayData | null>>());

  const fail = useCallback((message: string, title = 'Simulation failed') => {
    setState((prev) => ({ ...prev, isLoading: false, isPlaying: false, error: message }));
    toast({ title, description: message, variant: 'destructive' });
  }, [toast]);

  /** Load one day of a run, once, however often it is asked for. */
  const loadDay = useCallback((run: SimulationRun, date: string): Promise<SimulationDayData | null> => {
    const key = `${run.job_id}/${date}`;
    const pending = loadingDays.current.get(key);
    if (pending) return pending;

    const mine = session.current;
    const promise = (async () => {
      const result = await readFromServer(() => getSimulationDay(run.job_id, date)).catch(
        (error: Error) => ({ success: false as const, error: error.message }),
      );
      if (mine !== session.current || !network.current) return null;
      if (!result.success) {
        fail(result.error, 'Failed to load results');
        return null;
      }
      const day = toDayData(result.data, network.current);
      setState((prev) => ({ ...prev, days: withDay(prev.days, date, day, prev.currentDate) }));
      return day;
    })().finally(() => loadingDays.current.delete(key));

    loadingDays.current.set(key, promise);
    return promise;
  }, [fail]);

  /**
   * Wait for a run to finish, then show its first day. That it has finished
   * is told by JobFollower, which follows every run the user started, on
   * every page; this only shows it.
   */
  const follow = useCallback(async (run: SimulationRun) => {
    const mine = session.current;
    const followed = await followJob(run, getSimulationRun, {
      cancelled: () => mine !== session.current,
      onUpdate: (current) => setState((prev) => ({ ...prev, run: current })),
    });
    if (followed.outcome === 'cancelled') return;
    if (followed.outcome === 'unknown') {
      if (followed.lostContact) {
        fail(
          `${followed.error}. The simulation may still be running: open it from the list of runs in a while.`,
          'Lost contact with the simulation',
        );
      } else {
        fail(followed.error);
      }
      return;
    }

    const current = followed.job;
    if (current.status === 'failed') {
      fail('The simulation job failed on the server.');
      return;
    }

    const firstDate = runDates(current.params)[0];
    const day = await loadDay(current, firstDate);
    if (mine !== session.current || !day) return;

    setState((prev) => ({ ...prev, run: current, isLoading: false, currentDate: firstDate, currentHour: 0 }));
  }, [fail, loadDay]);

  const begin = useCallback((cityNetwork: CityNetwork) => {
    session.current += 1;
    network.current = cityNetwork;
    loadingDays.current.clear();
    setState({ ...EMPTY, isLoading: true });
  }, []);

  /** Show an existing run. One that is still being computed is waited for. */
  const openRun = useCallback((run: SimulationRun, cityNetwork: CityNetwork) => {
    begin(cityNetwork);
    setState((prev) => ({ ...prev, run }));
    void follow(run);
  }, [begin, follow]);

  const setCurrentTime = useCallback((date: string, hour: number) => {
    const run = state.run;
    if (!run) return;

    if (state.days[date]) {
      setState((prev) => ({ ...prev, currentDate: date, currentHour: hour }));
      return;
    }

    // Not in memory: keep showing the current hour until the day has arrived.
    const mine = session.current;
    void loadDay(run, date).then((day) => {
      if (day && mine === session.current) {
        setState((prev) => ({ ...prev, currentDate: date, currentHour: hour }));
      }
    });
  }, [state.run, state.days, loadDay]);

  // Load the next day before playback reaches it, so midnight does not stall.
  useEffect(() => {
    const { run, currentDate, currentHour, days } = state;
    if (!run || !currentDate || currentHour < PREFETCH_FROM_HOUR) return;
    const dates = runDates(run.params);
    const next = dates[dates.indexOf(currentDate) + 1];
    if (next && !days[next]) {
      void loadDay(run, next);
    }
  }, [state, loadDay]);

  const setPlaying = useCallback((playing: boolean) => {
    setState((prev) => ({ ...prev, isPlaying: playing }));
  }, []);

  const selectComponent = useCallback((
    component: Junction | Pipe | Sink | null,
    type: 'junction' | 'pipe' | 'sink' | null
  ) => {
    setState((prev) => ({
      ...prev,
      selectedComponent: component,
      selectedComponentType: type,
    }));
  }, []);

  const getCurrentHourData = useCallback(() => {
    if (!state.currentDate) return null;
    return state.days[state.currentDate]?.[hourKey(state.currentHour)] || null;
  }, [state.days, state.currentDate, state.currentHour]);

  const getAvailableDates = useCallback(() => {
    if (!state.run || !state.currentDate) return [];
    return runDates(state.run.params);
  }, [state.run, state.currentDate]);

  const resetSimulation = useCallback(() => {
    session.current += 1;
    network.current = null;
    loadingDays.current.clear();
    setState(EMPTY);
  }, []);

  // Stop following a run when the page is left.
  useEffect(() => () => {
    session.current += 1;
  }, []);

  return {
    ...state,
    /** The loaded days, or null while there is nothing to show. */
    data: state.currentDate ? state.days : null,
    openRun,
    setCurrentTime,
    setPlaying,
    selectComponent,
    getCurrentHourData,
    getAvailableDates,
    resetSimulation,
  };
};
