#!/bin/sh
# Runs once, on the first start of an empty data volume (postgres image entrypoint).
#
# Creates two roles and the application database:
#   buildflow_owner  owns the schema and runs migrations (DDL)
#   buildflow_app    used by the running API: data access only, no DDL.
#                    Later migrations revoke UPDATE/DELETE on append-only ledgers.
#
# Environment (set in the compose file):
#   BUILDFLOW_OWNER_PASSWORD, BUILDFLOW_APP_PASSWORD   required
#   BUILDFLOW_DB                                       default: buildflow
#   BUILDFLOW_EXTRA_DATABASES                          optional, space-separated (dev: buildflow_test)
set -eu

: "${BUILDFLOW_OWNER_PASSWORD:?BUILDFLOW_OWNER_PASSWORD is required}"
: "${BUILDFLOW_APP_PASSWORD:?BUILDFLOW_APP_PASSWORD is required}"
BUILDFLOW_DB="${BUILDFLOW_DB:-buildflow}"

psql() {
  command psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" "$@"
}

psql --dbname postgres \
  -v owner_pw="$BUILDFLOW_OWNER_PASSWORD" \
  -v app_pw="$BUILDFLOW_APP_PASSWORD" <<'SQL'
CREATE ROLE buildflow_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE buildflow_app LOGIN PASSWORD :'app_pw';
SQL

for db in $BUILDFLOW_DB ${BUILDFLOW_EXTRA_DATABASES:-}; do
  echo "Creating database $db"
  psql --dbname postgres -v db="$db" <<'SQL'
CREATE DATABASE :"db" OWNER buildflow_owner;
SQL
  psql --dbname "$db" <<'SQL'
ALTER SCHEMA public OWNER TO buildflow_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO buildflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE buildflow_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO buildflow_app;
ALTER DEFAULT PRIVILEGES FOR ROLE buildflow_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO buildflow_app;
SQL
done
