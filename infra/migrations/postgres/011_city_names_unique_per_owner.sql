-- migrate:up
-- A city name is unique among the cities of one owner, not among all cities.
-- The name only serves the owner to tell their cities apart. Unique across
-- all users, a refusal would tell one user that another one already has a
-- city of that name.
--
-- Data that met the old constraint meets the new one, so this cannot fail on
-- existing rows. Cities whose owner was deleted have a NULL owner_id and no
-- longer collide with anything, since NULLs are distinct in a UNIQUE
-- constraint. The index also serves the lists of cities by owner.
ALTER TABLE cities DROP CONSTRAINT IF EXISTS cities_name_key;
ALTER TABLE cities DROP CONSTRAINT IF EXISTS cities_owner_id_name_key;
ALTER TABLE cities ADD CONSTRAINT cities_owner_id_name_key UNIQUE (owner_id, name);

-- migrate:down
