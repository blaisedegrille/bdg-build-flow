#!/usr/bin/env bash
# Backs up one BuildFlow installation: the database and the uploaded files.
#
#   deploy/scripts/backup.sh [target-dir]
#
# Writes <target>/<project>-<timestamp>.dump (pg_dump custom format) and
# <project>-<timestamp>-files.tgz, then deletes backups of this installation older
# than BACKUP_KEEP_DAYS (default 14). Safe while the app runs: pg_dump reads a
# consistent snapshot. Files uploaded during the backup may be missing from the tar,
# but never half-written into the database's view.
#
# Cron example (daily at 02:30):
#   30 2 * * * BUILDFLOW_ENV=/srv/buildflow/acme.env /srv/buildflow/app/deploy/scripts/backup.sh /srv/backups >> /var/log/buildflow-backup.log 2>&1
set -euo pipefail
. "$(dirname "$0")/common.sh"

TARGET="$(mkdir -p "${1:-$DEPLOY_DIR/backups}" && cd "${1:-$DEPLOY_DIR/backups}" && pwd)"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DUMP="$TARGET/$PROJECT-$STAMP.dump"
FILES="$TARGET/$PROJECT-$STAMP-files.tgz"

log "Backing up '$PROJECT' to $TARGET"
# Written under a temporary name: a failed run never leaves a file that looks complete.
compose exec -T db pg_dump -U postgres -Fc buildflow > "$DUMP.partial"
mv "$DUMP.partial" "$DUMP"
docker run --rm -v "${PROJECT}_storage:/data:ro" -v "$TARGET:/backup" "$TOOL_IMAGE" \
  tar czf "/backup/$(basename "$FILES").partial" -C /data .
mv "$FILES.partial" "$FILES"

# Check the dump is readable before trusting it (and before deleting older ones).
compose exec -T db pg_restore --list < "$DUMP" > /dev/null
log "Written $(basename "$DUMP") ($(du -h "$DUMP" | cut -f1)), $(basename "$FILES") ($(du -h "$FILES" | cut -f1))"

find "$TARGET" -maxdepth 1 -type f \
  \( -name "$PROJECT-*.dump" -o -name "$PROJECT-*-files.tgz" \) \
  -mtime "+$KEEP_DAYS" -print -delete | sed 's/^/Deleted old backup: /'
log "Done"
