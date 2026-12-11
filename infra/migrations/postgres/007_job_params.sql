-- migrate:up
-- POSTGRES: keep the parameters a job was submitted with.
-- A simulation is defined by its date range, component age and anomaly count.
-- Without them a finished run cannot be described or repeated.
ALTER TABLE simulation_jobs
    ADD COLUMN IF NOT EXISTS params JSONB NOT NULL DEFAULT '{}'::jsonb;

-- migrate:down
