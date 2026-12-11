/**
 * Reading from the server through server actions, without waiting for good.
 *
 * Next.js 14 runs server actions through the router's queue, one at a time:
 * an action called while another is under way waits in the queue, unsent.
 * When the router navigates meanwhile (a link, router.push or replace, back
 * and forward), the navigation takes the place of the action under way, and
 * the actions waiting behind it are dropped: their callers' promises never
 * settle (next/dist/shared/lib/router/action-queue.js, up to 14.2.35). A page
 * that waits for such a read would wait for good, and a follower that repeats
 * one would stop. With a deadline the read fails instead, and is asked again
 * like any request that did not get through.
 *
 * A read can also fail on the way: the connection breaks off while the answer
 * is sent, as when the frontend that sends it is replaced or scaled down. The
 * call then throws a TypeError, as fetch does for any request that did not
 * get through ("Failed to fetch", "network error"), and is asked again after
 * a moment. An error the server function itself throws (not signed in, a
 * service that refused) is an answer, and is passed on at once.
 *
 * Only reads go through here. A change (submitting a job, deleting a city)
 * may well have been made when its answer is lost, so it is never repeated
 * or reported as failed on a timeout.
 */

/** A read gets this long. Every read of the system answers in a few seconds at most. */
export const READ_DEADLINE_MS = 20_000;

export class NoAnswerError extends Error {
  constructor() {
    super('The server did not answer in time');
    this.name = 'NoAnswerError';
  }
}

/** The answer of the call, or NoAnswerError when it has not come within the deadline. */
export function withDeadline<T>(call: Promise<T>, deadlineMs = READ_DEADLINE_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswerError()), deadlineMs);
  });
  return Promise.race([call, deadline]).finally(() => clearTimeout(timer));
}

/** How long a read that failed on the way waits before it is asked again, times its attempt. */
const PAUSE_AFTER_FAILURE_MS = 1_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A read that is asked again when its answer does not come, or breaks off on
 * the way. A read that was dropped by a navigation goes through the second
 * time, because the navigation is over by then. One that failed on the way
 * waits a moment first (1 s, then 2 s, ...), for the connection to be back.
 */
export async function readFromServer<T>(
  read: () => Promise<T>,
  { deadlineMs = READ_DEADLINE_MS, attempts = 4 }: { deadlineMs?: number; attempts?: number } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withDeadline(read(), deadlineMs);
    } catch (error) {
      const lostOnTheWay = error instanceof TypeError;
      if (!(error instanceof NoAnswerError || lostOnTheWay) || attempt >= attempts) throw error;
      if (lostOnTheWay) await sleep(PAUSE_AFTER_FAILURE_MS * attempt);
    }
  }
}
