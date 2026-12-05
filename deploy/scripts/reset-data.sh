#!/usr/bin/env bash
# Deletes the business data of an installation, for a test or demo system before a
# fresh seed. KEEPS: users (and their sign-in, sessions, roles), the employees linked to
# them, the company profile and logo, and the system tables (units, VAT rates, statuses,
# roles, permissions, document categories, phase templates, warehouses, settings).
# DELETES everything else: customers, projects, quotations, estimates, tasks, work
# reports, invoices, expenses, payments, stock, catalogue, equipment, calendar, notes,
# documents (with their files), notifications, the activity log and number sequences.
#
#   deploy/scripts/reset-data.sh
#
# Takes a backup first (backup.sh). Never run it on a system with real data.
set -euo pipefail
. "$(dirname "$0")/common.sh"

if [ "${BUILDFLOW_RESET_YES:-}" != "1" ]; then
  echo "This deletes ALL business data of '$PROJECT' (users and company profile stay)."
  read -r -p "Type the installation name ($PROJECT) to continue: " answer
  [ "$answer" = "$PROJECT" ] || { echo "Cancelled."; exit 1; }
fi

log "Backup first"
"$(dirname "$0")/backup.sh" "${BACKUP_DIR:-$DEPLOY_DIR/backups}"

psql_su() {
  compose exec -T db psql -U postgres -d buildflow -v ON_ERROR_STOP=1 -q "$@"
}

log "Deleting business data"
# Prints the storage keys of the files that go, for removal after the commit.
KEYS="$(psql_su -At <<'SQL'
BEGIN;
CREATE TEMP TABLE keep_tables (name text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO keep_tables VALUES
  ('schema_migrations'), ('units'), ('vat_rates'), ('project_statuses'), ('roles'),
  ('permissions'), ('role_permissions'), ('document_categories'), ('phase_templates'),
  ('app_settings'), ('company_profile'), ('users'), ('user_roles'), ('user_sessions'),
  ('password_tokens'), ('user_preferences'), ('warehouses'),
  -- emptied selectively below
  ('employees'), ('employee_cost_rates'), ('file_objects');

DO $$
DECLARE list text;
BEGIN
  SELECT string_agg(format('%I', tablename), ', ' ORDER BY tablename) INTO list
    FROM pg_tables WHERE schemaname = 'public'
     AND tablename NOT IN (SELECT name FROM keep_tables);
  -- RESTRICT: fails (and rolls back) if a kept table still points at deleted rows.
  EXECUTE 'TRUNCATE ' || list || ' RESTRICT';
END $$;

DELETE FROM employee_cost_rates
 WHERE employee_id NOT IN (SELECT employee_id FROM users WHERE employee_id IS NOT NULL);
DELETE FROM employees
 WHERE id NOT IN (SELECT employee_id FROM users WHERE employee_id IS NOT NULL);

CREATE TEMP TABLE gone ON COMMIT DROP AS
  SELECT id, storage_key FROM file_objects
   WHERE id IS DISTINCT FROM (SELECT logo_file_id FROM company_profile WHERE id = 1);
DELETE FROM file_objects WHERE id IN (SELECT id FROM gone);
SELECT storage_key FROM gone;
COMMIT;
SQL
)"

count=$(printf '%s\n' "$KEYS" | grep -c . || true)
if [ "$count" -gt 0 ]; then
  log "Removing $count stored file(s)"
  printf '%s\n' "$KEYS" | compose exec -T api sh -c \
    'cd /app/storage && while IFS= read -r k; do case "$k" in ""|/*|*..*) ;; *) rm -f -- "$k" ;; esac; done'
fi

log "Done. Kept: $(psql_su -At -c "SELECT count(*) FROM users") user(s), $(psql_su -At -c "SELECT count(*) FROM employees") employee(s), the company profile."
