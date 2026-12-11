-- migrate:up
-- BASE SCHEMA FOR POSTGRES DATABASE

-- Users & Auth
CREATE TABLE IF NOT EXISTS users (
    id          SERIAL PRIMARY KEY,
    email       VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role        VARCHAR(50) NOT NULL DEFAULT 'viewer',
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW()
);

  -- Cities (owner_id added vs old schema)
CREATE TABLE IF NOT EXISTS cities (
    id          SERIAL PRIMARY KEY,
    owner_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name        VARCHAR(255) UNIQUE NOT NULL,
    seed        INTEGER,
    width       INTEGER,
    height      INTEGER,
    template    VARCHAR(100),
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Roads, Buildings (unchanged from old schema)
CREATE TABLE IF NOT EXISTS roads (
    id           SERIAL PRIMARY KEY,
    city_id      INTEGER REFERENCES cities(id) ON DELETE CASCADE,
    start_x      FLOAT, start_y FLOAT,
    end_x        FLOAT, end_y   FLOAT,
    width        FLOAT,
    start_height FLOAT,
    end_height   FLOAT,
    road_type    VARCHAR(50)
);

CREATE TABLE IF NOT EXISTS buildings (
    id             SERIAL PRIMARY KEY,
    city_id        INTEGER REFERENCES cities(id) ON DELETE CASCADE,
    center_x       FLOAT, center_y FLOAT,
    width          FLOAT, height FLOAT,
    angle          FLOAT,
    building_type  VARCHAR(50),
    terrain_height FLOAT,
    corners        JSONB,
    connection_x   FLOAT,
    connection_y   FLOAT
);

  -- Network infrastructure
CREATE TABLE IF NOT EXISTS junctions (
    id           SERIAL PRIMARY KEY,
    city_id      INTEGER REFERENCES cities(id) ON DELETE CASCADE,
    coordinate_x FLOAT, coordinate_y FLOAT,
    height_m     FLOAT,
    is_source    BOOLEAN DEFAULT FALSE,
    p_bar_max    FLOAT
);

CREATE TABLE IF NOT EXISTS pipes (
    id              SERIAL PRIMARY KEY,
    city_id         INTEGER REFERENCES cities(id) ON DELETE CASCADE,
    from_junction   INTEGER REFERENCES junctions(id),
    to_junction     INTEGER REFERENCES junctions(id),
    diameter_m      FLOAT,
    length_km       FLOAT,
    material        VARCHAR(50)
);

CREATE TABLE IF NOT EXISTS sinks (
    id          SERIAL PRIMARY KEY,
    city_id     INTEGER REFERENCES cities(id) ON DELETE CASCADE,
    junction_id INTEGER REFERENCES junctions(id),
    building_id INTEGER REFERENCES buildings(id)
);

-- Async job tracking
CREATE TABLE IF NOT EXISTS simulation_jobs (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    city_id      INTEGER REFERENCES cities(id) ON DELETE CASCADE,
    type         VARCHAR(50) NOT NULL,  -- 'generate' | 'simulate'
    status       VARCHAR(50) NOT NULL DEFAULT 'queued',  -- queued | started | finished | failed
    created_at   TIMESTAMPTZ DEFAULT NOW(),
    started_at   TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    result       JSONB,
    error        TEXT
);

-- The administrator account. It has no usable password here: the auth
-- service sets one on start, from ADMIN_EMAIL and ADMIN_PASSWORD.
INSERT INTO users (email, password_hash, role)
VALUES ('admin@simiem.local', '!', 'admin')
ON CONFLICT (email) DO NOTHING;

-- migrate:down
