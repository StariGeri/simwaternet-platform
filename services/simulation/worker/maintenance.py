"""The worker process, with the system's own housekeeping added.

rq workers already do periodic maintenance (it is how lost jobs are found).
This worker also deletes the results of deleted simulations then, so the
cleanup needs no scheduler and no extra component: it happens wherever a
worker is running, every maintenance interval.
"""

from __future__ import annotations

import os
import sys

from rq import Worker

# the service root, for `db`, `models` and friends
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


class WorkHorseDied(Exception):
    """The process running a job ended without finishing it: a crash in
    native code, or the kernel killing it for memory."""


class SimulationWorker(Worker):
    def handle_work_horse_killed(self, job, retpid, ret_val, rusage):
        # rq runs each job in a child process. When that process dies on its
        # own, rq moves the job to failed (or re-queues it) but does not call
        # its on_failure callback, which it does when a whole worker is lost.
        # Without it the job's record would stay 'started' for good. Called
        # just before rq decides about the retry, like the callback is there.
        reason = f"signal {os.WTERMSIG(ret_val)}" if os.WIFSIGNALED(ret_val) else f"exit status {os.WEXITSTATUS(ret_val)}"
        error = WorkHorseDied(f"the process running job {job.id} ended unexpectedly ({reason})")
        self.log.warning("%s", error)
        try:
            job.execute_failure_callback(self.death_penalty_class, WorkHorseDied, error, None)
        except Exception:
            # rq has logged it; moving the job on must still happen
            pass

    def run_maintenance_tasks(self):
        super().run_maintenance_tasks()
        try:
            from worker.cleanup import purge_deleted_results

            jobs, rows = purge_deleted_results()
            if jobs:
                self.log.info("Deleted %s result rows of %s deleted simulations", rows, jobs)
        except Exception:
            # housekeeping must never take the worker down
            self.log.exception("Could not delete the results of deleted simulations")
