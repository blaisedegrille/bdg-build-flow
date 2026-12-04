-- Runs once, on the first start of an empty data volume.
-- DEVELOPMENT ONLY: the passwords below are not secrets.
--
-- Two roles, as in production:
--   buildflow_owner  owns the schema and runs migrations (DDL)
--   buildflow_app    used by the running API: data access only, no DDL.
--                    Later migrations revoke UPDATE/DELETE on append-only ledgers.

CREATE ROLE buildflow_owner LOGIN PASSWORD 'buildflow_owner';
CREATE ROLE buildflow_app LOGIN PASSWORD 'buildflow_app';

CREATE DATABASE buildflow OWNER buildflow_owner;
CREATE DATABASE buildflow_test OWNER buildflow_owner;

\connect buildflow
ALTER SCHEMA public OWNER TO buildflow_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO buildflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE buildflow_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO buildflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE buildflow_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO buildflow_app;

\connect buildflow_test
ALTER SCHEMA public OWNER TO buildflow_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO buildflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE buildflow_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO buildflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE buildflow_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO buildflow_app;
