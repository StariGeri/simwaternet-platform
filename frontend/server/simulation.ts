'use server';

import { authFetch } from "@/server/api";
import { apiBase } from "@/server/config";
import { GenerationJob } from "@/types/city";
import { NewSimulation, RunDayResults, RunSummary, SimulationRun } from "@/types/simulation";

type Result<T> =
  | { success: true; data: T }
  | { success: false; error: string; statusCode: number };

async function request<T>(path: string, failure: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const response = await authFetch(`${apiBase()}/simulation${path}`, init);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const reason = typeof body?.detail === 'string' ? body.detail : `status ${response.status}`;
      return { success: false, error: `${failure}: ${reason}`, statusCode: response.status };
    }
    return { success: true, data: await response.json() };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'An unknown error occurred',
      statusCode: 500,
    };
  }
}

/**
 * Queue a simulation. This returns as soon as the job is accepted. The run
 * itself takes seconds to minutes, so the caller follows it with
 * getSimulationRun instead of holding a request open.
 */
export const submitSimulation = async (cityId: number, simulation: NewSimulation) =>
  request<SimulationRun>('/jobs/simulate', 'Failed to submit simulation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      city_id: cityId,
      start_date: simulation.startDate,
      end_date: simulation.endDate,
      age: simulation.ageUpperBound ?? 10,
      random_anomalies: simulation.randomAnomalies ?? 0,
    }),
  });

/** Current state of one run. */
export const getSimulationRun = async (jobId: string) =>
  request<SimulationRun>(`/jobs/${jobId}`, 'Failed to load the simulation');

/** Every simulation of a city, newest first. */
export const listSimulationRuns = async (cityId: number) =>
  request<SimulationRun[]>(`/jobs?city_id=${cityId}&type=simulate`, 'Failed to load simulations');

/** The hourly results of one day (YYYY-MM-DD) of a finished run. */
export const getSimulationDay = async (jobId: string, date: string) =>
  request<RunDayResults>(`/jobs/${jobId}/results?date=${date}`, 'Failed to load simulation results');

/** A finished run in figures: hourly pressure and consumption, wear, anomalies. */
export const getRunSummary = async (jobId: string) =>
  request<RunSummary>(`/jobs/${jobId}/summary`, 'Failed to load the simulation summary');

/** Current state of a generation job. */
export const getGenerationJob = async (jobId: string) =>
  request<GenerationJob>(`/jobs/${jobId}`, 'Failed to load the generation job');

/**
 * The user's own jobs that have not ended yet, generations and simulations,
 * oldest first. A city being generated has no id yet and a run is followed
 * by the page that started it, so a page that was reloaded finds them here.
 */
export const listUnfinishedJobs = async () =>
  request<(GenerationJob | SimulationRun)[]>('/jobs/unfinished', 'Failed to load what is still running');
