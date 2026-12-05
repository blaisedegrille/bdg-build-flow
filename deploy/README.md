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

### Demo data (optional)

To try the system with realistic data, seed it once the owner has set a password. Use a
test installation, not one with real data; the script refuses if projects already exist.

```bash
docker compose -f deploy/compose.yaml exec api \
  node dist/cli/seed-demo.js --email owner@example.com --password '…'
```

It goes through the API, so all numbering, ledgers and totals behave as in real use. It
creates the following, with dates around today:

- 6 employees
- 3 sign-in users (project manager, worker, accountant), all with the password
  `Demo-jelszo-2026`, or the one given with `--demo-password`
- suppliers, materials with stock, and equipment
- customers, estimates and quotations (three accepted, which become projects)
- tasks, two weeks of work reports, expenses, invoices and payments
- calendar events and notes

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

### Starting the demo over

`deploy/scripts/reset-data.sh` deletes all business data, but keeps users with their
logins, the employees linked to them, the company profile with its logo, and the system
tables. It takes a backup first and asks for the installation name. Then seed again,
for example with existing users as the project managers:

```bash
deploy/scripts/reset-data.sh
docker compose exec api node dist/cli/seed-demo.js --email owner@… --password '…' \
  --existing-user someone@… --existing-user someone.else@…
```

Never run it on a system with real data.

### Behind a proxy that already runs in Docker

If ports 80/443 belong to Nginx Proxy Manager, Traefik or similar in a container, use the
`compose.proxy.yaml` overlay. The web container then publishes no port; it joins the
proxy's network under the name `buildflow-web` instead. In `deploy/.env`:

```text
COMPOSE_FILE=compose.yaml:compose.proxy.yaml
PROXY_NETWORK=npm_default
```

Then point the proxy at `http://buildflow-web:8080` and let it issue the certificate.
Run compose from `deploy/`, or via the scripts, so that `COMPOSE_FILE` is picked up.

## Upgrading

```bash
git pull                     # or: git checkout <release tag>
deploy/scripts/upgrade.sh    # backup → build → migrate → restart
```

The app keeps running while the new images build. Migrations run before the new API
starts; if one fails, the script stops, the old containers keep serving and the backup it
just took is the way back. Skip that backup with `SKIP_BACKUP=1` only if you have a fresh one.

## Backup and restore

`deploy/scripts/backup.sh [dir]` writes the database (`pg_dump` custom format) and the
uploaded files (tar) to `dir` (default `deploy/backups/`), checks that the dump is
readable, and deletes this installation's backups older than `BACKUP_KEEP_DAYS` (14).
It is safe to run while the app is in use. Run it daily from cron and copy the folder
**off the host** (another disk, NAS or cloud storage). A backup on the same disk does not
survive a disk failure.

```text
30 2 * * * /srv/buildflow/app/deploy/scripts/backup.sh /srv/backups >> /var/log/buildflow-backup.log 2>&1
```

To restore, on a working installation (`deploy/.env` set, started once):

```bash
deploy/scripts/restore.sh /srv/backups/buildflow-20261205-023000.dump
```

The script asks for the installation name to confirm, then:

1. Stops the app.
2. Restores the database in a single transaction, so a failure leaves the old data in place.
3. Replaces the files.
4. Starts the app again. A backup from an older version gets the newer migrations.

Test a restore on a spare machine now and then: a backup that was never restored is a hope.

All three scripts use `deploy/.env`. For another installation, set
`BUILDFLOW_ENV=/srv/buildflow/acme.env`.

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
