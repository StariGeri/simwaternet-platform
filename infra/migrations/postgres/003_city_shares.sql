-- migrate:up
-- Add missing columns to existing tables
ALTER TABLE buildings ADD COLUMN IF NOT EXISTS area FLOAT;
ALTER TABLE buildings ADD COLUMN IF NOT EXISTS max_occupants INTEGER;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS input_mode VARCHAR(50);

-- Sharing table for role-based access
CREATE TABLE IF NOT EXISTS city_shares (
    city_id   INTEGER REFERENCES cities(id) ON DELETE CASCADE,
    user_id   INTEGER REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (city_id, user_id)
);

-- migrate:down
