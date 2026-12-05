#!/usr/bin/env bash
# Upgrades one installation to the code in this checkout: backup, build, migrate, restart.
#
#   git pull   (or: git checkout <release tag>)
#   deploy/scripts/upgrade.sh
#
# The running app stays up while the new images build. Migrations run before the new
# API starts; if one fails, the script stops, the old containers keep running and the
# backup taken first is the way back (restore.sh). Set BUILDFLOW_VERSION in the env file
# to tag the images.
set -euo pipefail
. "$(dirname "$0")/common.sh"

if [ "${SKIP_BACKUP:-}" != "1" ]; then
  log "Backup before upgrading"
  "$(dirname "$0")/backup.sh" "${BACKUP_DIR:-$DEPLOY_DIR/backups}"
fi

log "Building images"
compose build

log "Running migrations"
if ! compose run --rm migrate; then
  echo "Migration failed. The app was not restarted and still runs the old version." >&2
  echo "Logs above; to go back to the state before: restore.sh with the backup just made." >&2
  exit 1
fi

log "Restarting with the new version"
compose up -d
# The web container starts only once the API reports healthy.
for _ in $(seq 1 60); do
  [ "$(compose ps --format '{{.Health}}' api 2>/dev/null)" = "healthy" ] && break
  sleep 2
done
compose ps
[ "$(compose ps --format '{{.Health}}' api)" = "healthy" ] ||
  { echo "The API did not become healthy: compose logs api" >&2; exit 1; }
log "Done"
