# Shared by backup.sh, restore.sh and upgrade.sh. Not run on its own.
#
# BUILDFLOW_ENV  the installation's env file (default: deploy/.env)

DEPLOY_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${BUILDFLOW_ENV:-$DEPLOY_DIR/.env}"
[ -f "$ENV_FILE" ] || { echo "No env file: $ENV_FILE (set BUILDFLOW_ENV)" >&2; exit 1; }

# The project name decides the volume names; read it as compose does.
PROJECT="$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' "$ENV_FILE" | tail -n 1)"
PROJECT="${PROJECT:-buildflow}"
# Any small image with tar will do; the database image is already on the host.
TOOL_IMAGE="postgres:18-alpine3.24"

compose() {
  docker compose -f "$DEPLOY_DIR/compose.yaml" --env-file "$ENV_FILE" "$@"
}

log() {
  printf '%s %s\n' "$(date '+%F %T')" "$*"
}
