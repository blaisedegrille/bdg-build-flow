# Deploying BuildFlow

Each client company gets its own installation: its own containers, database, file storage and
settings, all from the same images. `compose.yaml` describes one installation.

```text
            host :8180 (127.0.0.1 by default)
                     │
              ┌──────▼──────┐   /api/*   ┌─────────┐        ┌──────────────┐
  browser ───►│ web (nginx) │──────────►│   api   │───────►│ db (Postgres │
              │ Angular app │            │ NestJS  │        │     18)      │
              └─────────────┘            └────▲────┘        └──────▲───────┘
                                              │ starts after       │
                                         ┌────┴────┐  migrates     │
                                         │ migrate │───────────────┘
                                         └─────────┘ (runs once per start, then exits)
```

| Service   | Image                    | Notes                                                                                                            |
| --------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `db`      | `postgres:18-alpine3.24` | Internal only. First start creates the `buildflow_owner` and `buildflow_app` roles and the `buildflow` database. |
| `migrate` | `buildflow-api`          | Applies pending migrations as the owner role, then exits. The API waits for it to succeed.                       |
| `api`     | `buildflow-api`          | Internal only; connects as the app role (no DDL). Files go to the `storage` volume.                              |
| `web`     | `buildflow-web`          | nginx serving the app and proxying `/api`. The only published port.                                              |

Containers run as non-root users with a read-only root filesystem, no Linux capabilities and
rotated logs.

## First installation

Prerequisites: Docker Engine with the Compose plugin.

```bash
cp deploy/.env.example deploy/.env
# Edit deploy/.env: set POSTGRES_PASSWORD, DB_OWNER_PASSWORD, DB_APP_PASSWORD
#   (letters and digits only, e.g. `openssl rand -hex 24`), JWT_SECRET
#   (`openssl rand -hex 32`) and COMPOSE_PROJECT_NAME.
docker compose -f deploy/compose.yaml up -d --build      # or: pnpm stack:up
docker compose -f deploy/compose.yaml ps                 # all services healthy, migrate exited 0
curl http://127.0.0.1:8180/api/v1/health
```

Create the first owner account. It prints a one-time link (valid 72 hours) for setting
the password; the owner then creates every other user in the app:

```bash
docker compose -f deploy/compose.yaml run --rm api \
  node dist/cli/create-owner.js --email owner@example.com --name "Kovács Anna"
```

The passwords are applied when the database volume is first created. Changing them in
`deploy/.env` later does not change them in the database: use `ALTER ROLE … PASSWORD` too.

## HTTPS

The `web` container speaks plain HTTP. Put a TLS-terminating reverse proxy in front of it;
login uses `Secure` cookies, which browsers only send over HTTPS. With `WEB_BIND=127.0.0.1`
(the default) the app is reachable only through that proxy. A minimal Caddy example, which
obtains certificates automatically:

```text
buildflow.example-client.hu {
    header Strict-Transport-Security "max-age=31536000"
    reverse_proxy 127.0.0.1:8180
}
```

HSTS belongs on the proxy, the only part that sees HTTPS. Add it once the certificate
works: browsers then refuse plain HTTP for a year.

## Upgrading

```bash
git pull                                          # or check out the release tag
docker compose -f deploy/compose.yaml up -d --build
```

`migrate` runs again and applies only new migrations; the API restarts after it succeeds. If a
migration fails, the old API container keeps its state and the new one does not start: check
`docker compose -f deploy/compose.yaml logs migrate`. Back up before every upgrade.

## Backup and restore

Back up both the database and the file storage volume.

```bash
P=buildflow   # COMPOSE_PROJECT_NAME
# Database (custom format, compressed)
docker compose -f deploy/compose.yaml exec -T db pg_dump -U postgres -Fc buildflow > buildflow-$(date +%F).dump
# Files
docker run --rm -v ${P}_storage:/data:ro -v "$PWD":/backup alpine tar czf /backup/storage-$(date +%F).tgz -C /data .
```

Restore into a fresh installation (after `up` has created the empty database):

```bash
docker compose -f deploy/compose.yaml stop api web
docker compose -f deploy/compose.yaml exec -T db pg_restore -U postgres -d buildflow --clean --if-exists < buildflow-YYYY-MM-DD.dump
docker run --rm -v ${P}_storage:/data -v "$PWD":/backup alpine tar xzf /backup/storage-YYYY-MM-DD.tgz -C /data
docker compose -f deploy/compose.yaml start api web
```

## Several installations on one host

Give each its own directory (or env file) with a different `COMPOSE_PROJECT_NAME` and
`WEB_PORT` (default 8180; pick any free port). Containers, networks and volumes are prefixed with the project name, so the
installations never share data.

```bash
docker compose -f deploy/compose.yaml --env-file /srv/buildflow/acme.env up -d
docker compose -f deploy/compose.yaml --env-file /srv/buildflow/kovacs-epito.env up -d
```

## Development

For day-to-day development only the database runs in a container (`compose.dev.yaml`,
`pnpm db:up`); the API and web app run on the host with hot reload. See the root README.
