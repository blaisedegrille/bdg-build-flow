#!/usr/bin/env bash
# Restores a backup made by backup.sh into this installation, replacing ALL its data.
#
#   deploy/scripts/restore.sh <backup.dump> [files.tgz]
#
# The installation must be set up (deploy/.env, `docker compose up` run once), so the
# database roles exist. The app is stopped during the restore and started again after.
# The database is restored in one transaction: if it fails, the old data stays.
set -euo pipefail
. "$(dirname "$0")/common.sh"

DUMP="${1:?Usage: restore.sh <backup.dump> [files.tgz]}"
FILES="${2:-${DUMP%.dump}-files.tgz}"
[ -f "$DUMP" ] || { echo "No such dump: $DUMP" >&2; exit 1; }
[ -f "$FILES" ] || { echo "No such file archive: $FILES" >&2; exit 1; }

if [ "${BUILDFLOW_RESTORE_YES:-}" != "1" ]; then
  echo "This replaces every record and file of '$PROJECT' with the backup:"
  echo "  $DUMP"
  echo "  $FILES"
  read -r -p "Type the installation name ($PROJECT) to continue: " answer
  [ "$answer" = "$PROJECT" ] || { echo "Cancelled."; exit 1; }
fi

log "Checking the dump"
compose up -d --wait db
compose exec -T db pg_restore --list < "$DUMP" > /dev/null

log "Stopping the app"
compose stop web api

log "Restoring the database"
compose exec -T db pg_restore -U postgres -d buildflow \
  --clean --if-exists --single-transaction --exit-on-error < "$DUMP"

log "Restoring the files"
# The API runs as the image's `node` user (uid 1000) and must own what it reads and writes.
FILES_DIR="$(cd "$(dirname "$FILES")" && pwd)"
docker run --rm -v "${PROJECT}_storage:/data" -v "$FILES_DIR:/backup:ro" "$TOOL_IMAGE" \
  sh -c "find /data -mindepth 1 -delete && tar xzf '/backup/$(basename "$FILES")' -C /data && chown -R 1000:1000 /data"

# A backup from an older version gets the newer migrations here.
log "Applying migrations and starting the app"
compose up -d
log "Done. Users must sign in again if the backup is older than their session."
