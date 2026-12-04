# 0003. Containerized deployment

**Status:** Accepted · **Date:** 2026-12-04

## Context

Each client gets a dedicated installation (spec section 1.2). Installations must be repeatable,
isolated from each other and upgradable from one codebase.

## Decision

- Two images built from the repository root: `buildflow-api` (Node 24 Alpine, production
  dependencies only via `pnpm deploy`) and `buildflow-web` (Angular build served by
  unprivileged nginx).
- One installation = one Compose project (`deploy/compose.yaml`): `db`, `migrate`, `api`, `web`.
  `COMPOSE_PROJECT_NAME` separates installations on the same host.
- Migrations run in a one-off `migrate` container (same image as the API, owner role) before
  the API starts; the API depends on it completing successfully.
- nginx serves the app and proxies `/api`, so the browser sees one origin (simple cookies, no
  CORS). It sets security headers including a strict Content Security Policy; critical-CSS
  inlining is disabled in the Angular production build because it needs an inline script.
- Only `web` publishes a port, bound to 127.0.0.1 by default. TLS is terminated by a reverse
  proxy in front (Caddy, Traefik or the host's nginx), outside this Compose file.
- Hardening: non-root users, read-only root filesystems, all capabilities dropped,
  `no-new-privileges`, rotated JSON logs.
- PostgreSQL roles and databases are created by `deploy/postgres/init/01-roles-and-databases.sh`
  from environment variables, shared by the development and full-stack Compose files.

## Consequences

- An upgrade is `git pull` + `docker compose up -d --build`; backups must cover the `db-data`
  and `storage` volumes (see `deploy/README.md`).
- CI builds both images and starts the full stack on every push.
- A registry for prebuilt, versioned images is not set up yet; installations build locally.
