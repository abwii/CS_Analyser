-- The accounts seeded by 000001 share a password hash that is public in this
-- repository. Remove any that still use it; accounts whose password was
-- changed since are kept. The first admin now comes from ADMIN_EMAIL and
-- ADMIN_PASSWORD (see admin.EnsureInitialAdmin).
DELETE FROM admin_users
WHERE password_hash = '$2a$10$PO.WVnpVbPFQ8oyVApdHc.j4drQ30c1vHxmfpKzIWG89vqkC3QgC2';
