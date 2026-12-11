-- migrate:up
-- POSTGRES: how far a simulation has got, so that it can be shown while it runs.
-- The worker counts the hours it has simulated. A generation has no such steps
-- and leaves it empty.
ALTER TABLE simulation_jobs
    ADD COLUMN IF NOT EXISTS hours_done INTEGER;

-- migrate:down
