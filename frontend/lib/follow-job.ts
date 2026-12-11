/**
 * Following a job of the simulation service until it has finished.
 *
 * Generating a city and running a simulation are both accepted at once and
 * computed later by a worker. The page that asked follows the job with short
 * status requests instead of holding one request open.
 */

import { withDeadline } from './server-read';

export interface FollowedJob {
  job_id: string;
  status: string;
}

export type JobAnswer<J> =
  | { success: true; data: J }
  | { success: false; error: string; statusCode: number };

export type FollowOutcome<J> =
  /** The job reached a final state: finished or failed. */
  | { outcome: 'final'; job: J }
  /** The status could not be read. With lostContact the job may well still be running. */
  | { outcome: 'unknown'; error: string; lostContact: boolean }
  | { outcome: 'cancelled' };

const POLL_INTERVAL_MS = 1500;
// While a job is followed, the server may be out of reach for a moment: a
// service is being replaced, or is at capacity and refuses the request. The
// job itself goes on regardless, so a poll that fails is simply repeated, and
// the job is given up on only when no poll has succeeded for this long.
const POLL_PATIENCE_MS = 60_000;
// A status request is small and answered at once; one that takes longer than
// this is given up and asked again.
const POLL_DEADLINE_MS = 5_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const isRunning = (job: FollowedJob) => job.status === 'queued' || job.status === 'started';

/**
 * An answer about the job itself (it does not exist, it may not be seen),
 * which asking again will not change. Everything else is about reaching the
 * server. 408 and 429 are the two 4xx answers that ask to be tried again.
 */
const isFinalAnswer = (statusCode: number) =>
  statusCode >= 400 && statusCode < 500 && statusCode !== 408 && statusCode !== 429;

export async function followJob<J extends FollowedJob>(
  job: J,
  load: (jobId: string) => Promise<JobAnswer<J>>,
  options: {
    /** Asked before and after every wait: true when nobody is interested any more. */
    cancelled?: () => boolean;
    /** Called with every state that was read. */
    onUpdate?: (job: J) => void;
  } = {},
): Promise<FollowOutcome<J>> {
  const cancelled = options.cancelled ?? (() => false);
  let current = job;
  let failingSince: number | null = null;

  while (isRunning(current)) {
    await sleep(POLL_INTERVAL_MS);
    if (cancelled()) return { outcome: 'cancelled' };

    // A request that does not even reach the web server throws, and one
    // that never answers (see server-read.ts) runs out of time: both count
    // as a failed poll like any other.
    const answer = await withDeadline(load(current.job_id), POLL_DEADLINE_MS).catch(
      (): JobAnswer<J> => ({ success: false, error: 'The server could not be reached', statusCode: 0 }),
    );
    if (cancelled()) return { outcome: 'cancelled' };

    if (!answer.success) {
      failingSince ??= Date.now();
      if (isFinalAnswer(answer.statusCode)) {
        return { outcome: 'unknown', error: answer.error, lostContact: false };
      }
      if (Date.now() - failingSince >= POLL_PATIENCE_MS) {
        return { outcome: 'unknown', error: answer.error, lostContact: true };
      }
      continue;
    }

    failingSince = null;
    current = answer.data;
    options.onUpdate?.(current);
  }

  return { outcome: 'final', job: current };
}
