-- migrate:up
-- The first schema version created the administrator with a password that
-- was written in this repository (admin123). Wherever that password is still
-- in place, it is made unusable. The auth service sets the real one on start,
-- from ADMIN_EMAIL and ADMIN_PASSWORD.
UPDATE users
SET password_hash = '!', updated_at = NOW()
WHERE email = 'admin@simiem.local'
  AND password_hash = '$2a$12$9zRKMfDdjuzPZIDXce8I9e6oh.xen5UYQbVt4q5GDZMGxqvoVLyd.';

-- migrate:down
