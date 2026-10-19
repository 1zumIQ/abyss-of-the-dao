-- One-time provisioning on the reviewed, fresh Supabase candidate database.
-- Run as its platform administrator with psql ON_ERROR_STOP=1, before restoring
-- business objects as workshop_owner. Existing roles/schema intentionally fail:
-- inspect an existing installation instead of silently changing its privileges.
-- Set distinct passwords using psql \password after provisioning; no secrets
-- belong in this file. This is not a Drizzle business migration.
BEGIN;

CREATE ROLE workshop_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE workshop_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA drizzle AUTHORIZATION workshop_owner;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO workshop_owner;
GRANT USAGE ON SCHEMA public TO workshop_runtime;
REVOKE ALL ON SCHEMA drizzle FROM PUBLIC, anon, authenticated, service_role;

-- Default privileges are keyed by the object creator. Restore with
-- --no-owner --no-privileges --role=workshop_owner so these rules apply.
ALTER DEFAULT PRIVILEGES FOR ROLE workshop_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE workshop_owner REVOKE USAGE ON TYPES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE workshop_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO workshop_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE workshop_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO workshop_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE workshop_owner IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO workshop_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE workshop_owner IN SCHEMA public
  GRANT USAGE ON TYPES TO workshop_runtime;

COMMIT;
