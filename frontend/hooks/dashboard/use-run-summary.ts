'use client';

import { useQuery } from '@tanstack/react-query';
import { getRunSummary, listSimulationRuns } from '@/server/simulation';
import { readFromServer } from '@/lib/server-read';
import { isRunning } from '@/lib/follow-job';

/** Every simulation of a city, newest first. Refreshed while one of them is still being computed. */
export const useRunsQuery = (cityId: number | null) =>
  useQuery({
    queryKey: ['simulation-runs', cityId],
    enabled: cityId !== null,
    queryFn: async () => {
      const result = await readFromServer(() => listSimulationRuns(cityId as number));
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    refetchInterval: (query) => (query.state.data?.some(isRunning) ? 3000 : false),
  });

/** A finished run in figures. A finished run never changes, so it is fetched once. */
export const useRunSummaryQuery = (jobId: string | null) =>
  useQuery({
    queryKey: ['run-summary', jobId],
    enabled: jobId !== null,
    queryFn: async () => {
      const result = await readFromServer(() => getRunSummary(jobId as string));
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    staleTime: Infinity,
  });
