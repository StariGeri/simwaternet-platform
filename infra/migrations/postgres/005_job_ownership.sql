-- migrate:up
-- POSTGRES: record who submitted each job.
-- A generation job has no city until it finishes, so city ownership alone
-- cannot decide who may follow it.
ALTER TABLE simulation_jobs
    ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_simulation_jobs_city ON simulation_jobs (city_id, created_at DESC);

-- migrate:down
