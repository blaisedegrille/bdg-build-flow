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

# COMPOSE_FILE in the env file (e.g. compose.yaml:compose.proxy.yaml) chooses the files,
# relative to deploy/; the default is compose.yaml alone.
COMPOSE_FILES="$(sed -n 's/^COMPOSE_FILE=//p' "$ENV_FILE" | tail -n 1)"
COMPOSE_ARGS=()
IFS=':' read -r -a _files <<< "${COMPOSE_FILES:-compose.yaml}"
for _f in "${_files[@]}"; do
  case "$_f" in /*) ;; *) _f="$DEPLOY_DIR/$_f" ;; esac
  COMPOSE_ARGS+=(-f "$_f")
done

compose() {
  docker compose "${COMPOSE_ARGS[@]}" --env-file "$ENV_FILE" "$@"
}

log() {
  printf '%s %s\n' "$(date '+%F %T')" "$*"
}
