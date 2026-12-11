-- migrate:up
-- TIMESCALE: keep everything the simulator computes for a component.
-- The typed columns hold the hydraulic values that are queried and charted.
-- details holds the rest of the wear model (age, wear factors, flow detail),
-- which is only ever read back together with its row.
ALTER TABLE junction_states ADD COLUMN IF NOT EXISTS details JSONB;
ALTER TABLE pipe_states     ADD COLUMN IF NOT EXISTS details JSONB;
ALTER TABLE sink_states     ADD COLUMN IF NOT EXISTS details JSONB;

-- migrate:down
