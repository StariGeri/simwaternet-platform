-- migrate:up
-- Simulation results live in another database (TimescaleDB), so deleting a
-- job here cannot cascade to them. Instead, every deleted simulation job is
-- written down in the same transaction that deletes it. The workers read this
-- list, delete the results of those jobs, and cross them off.
--
-- A trigger rather than application code: a job row disappears in more than
-- one way (most often as part of deleting its city, by cascade), and the list
-- must be complete whichever way it was.
CREATE TABLE IF NOT EXISTS deleted_simulation_jobs (
    job_id     UUID PRIMARY KEY,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION record_deleted_simulation_job() RETURNS trigger AS $$
BEGIN
    INSERT INTO deleted_simulation_jobs (job_id) VALUES (OLD.id) ON CONFLICT DO NOTHING;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS simulation_job_deleted ON simulation_jobs;
CREATE TRIGGER simulation_job_deleted
    AFTER DELETE ON simulation_jobs
    FOR EACH ROW
    WHEN (OLD.type = 'simulate')
    EXECUTE FUNCTION record_deleted_simulation_job();

-- migrate:down
