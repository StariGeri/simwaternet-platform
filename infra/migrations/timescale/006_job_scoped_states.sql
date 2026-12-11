-- migrate:up
-- TIMESCALE: scope simulation output to the job that produced it.
-- Rows used to be keyed by city only, so every run on a city wrote into the
-- same key space and runs could not be told apart.
-- Rows written before this migration keep a NULL job_id and belong to no job.
ALTER TABLE junction_states ADD COLUMN IF NOT EXISTS job_id UUID;
ALTER TABLE pipe_states     ADD COLUMN IF NOT EXISTS job_id UUID;
ALTER TABLE sink_states     ADD COLUMN IF NOT EXISTS job_id UUID;

CREATE INDEX IF NOT EXISTS idx_junction_states_job ON junction_states (job_id, time);
CREATE INDEX IF NOT EXISTS idx_pipe_states_job     ON pipe_states (job_id, time);
CREATE INDEX IF NOT EXISTS idx_sink_states_job     ON sink_states (job_id, time);

-- migrate:down
