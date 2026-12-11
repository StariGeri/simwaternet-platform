import { create } from 'zustand';
import { GenerationJob } from '@/types/city';
import { SimulationRun } from '@/types/simulation';

/** Something this user started that a worker computes in the background. */
export type BackgroundJob = GenerationJob | SimulationRun;

/**
 * The cities being generated and the simulations being computed that this
 * user started. Asking for either returns as soon as the job is accepted.
 * JobFollower keeps every job here up to date and removes it when it has
 * ended; the city list, the run list and the menu show them meanwhile.
 */
interface JobState {
  /** Oldest first. */
  jobs: BackgroundJob[];
  /** Add a job, or replace the one with its id by a newer state of it. */
  track: (job: BackgroundJob) => void;
  untrack: (jobId: string) => void;
  clear: () => void;
}

export const useJobStore = create<JobState>((set) => ({
  jobs: [],
  track: (job) =>
    set(({ jobs }) =>
      jobs.some((known) => known.job_id === job.job_id)
        ? { jobs: jobs.map((known) => (known.job_id === job.job_id ? job : known)) }
        : { jobs: [...jobs, job] },
    ),
  untrack: (jobId) => set(({ jobs }) => ({ jobs: jobs.filter((job) => job.job_id !== jobId) })),
  clear: () => set({ jobs: [] }),
}));

export const isGeneration = (job: BackgroundJob): job is GenerationJob => job.type === 'generate';
export const isSimulation = (job: BackgroundJob): job is SimulationRun => job.type === 'simulate';

/** The name a city being generated is shown by. */
export const generationName = (job: GenerationJob) => job.params.name ?? 'A new city';
