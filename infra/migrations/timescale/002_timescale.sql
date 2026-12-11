-- migrate:up
-- BASE SCHEMA FOR TIMESCALE DATABASE

-- Keep your existing timescale schema, just cleaned up
CREATE TABLE IF NOT EXISTS junction_states (
    time         TIMESTAMPTZ NOT NULL,
    city_id      INTEGER NOT NULL,
    junction_id  INTEGER NOT NULL,
    p_bar        FLOAT,
    wear         FLOAT,
    anomaly      SMALLINT DEFAULT 0
);
SELECT create_hypertable('junction_states', 'time', if_not_exists => TRUE);

CREATE TABLE IF NOT EXISTS pipe_states (
    time         TIMESTAMPTZ NOT NULL,
    city_id      INTEGER NOT NULL,
    pipe_id      INTEGER NOT NULL,
    v_mean_m_per_s FLOAT,
    p_from_bar   FLOAT,
    p_to_bar     FLOAT,
    mdot_kg_per_s FLOAT,
    wear         FLOAT,
    anomaly      SMALLINT DEFAULT 0
);
SELECT create_hypertable('pipe_states', 'time', if_not_exists => TRUE);

CREATE TABLE IF NOT EXISTS sink_states (
    time         TIMESTAMPTZ NOT NULL,
    city_id      INTEGER NOT NULL,
    sink_id      INTEGER NOT NULL,
    mdot_kg_per_s FLOAT,
    wear         FLOAT,
    anomaly      SMALLINT DEFAULT 0
);
SELECT create_hypertable('sink_states', 'time', if_not_exists => TRUE);

-- migrate:down
