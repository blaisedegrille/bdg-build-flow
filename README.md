# BuildFlow

Construction business management system: customers, projects, quotations, professional cost
estimation, inventory, equipment, work reports and project finances. Each client company gets
its own installation, database and branding from one codebase.

- Specification: [`initial-plan.md`](initial-plan.md)
- Architecture: [`docs/architecture.md`](docs/architecture.md)
- Decisions: [`docs/adr/`](docs/adr/README.md)

## Repository layout

```text
apps/api/             NestJS REST API (ESM, TypeORM, PostgreSQL)
apps/web/             Angular web app (PWA)
packages/contracts/   Types and constants shared by the API and the web app
deploy/               Docker Compose and database setup
docs/                 Architecture and decision records
```

## Prerequisites

- Node.js 24 (`.nvmrc`), with pnpm via Corepack: `corepack enable`
- Docker, for the development database

## Getting started

```bash
pnpm install
pnpm db:up                              # PostgreSQL 18 on localhost:5433
cp apps/api/.env.example apps/api/.env
pnpm --filter @buildflow/contracts build
pnpm db:migrate                         # apply migrations as the schema owner
pnpm dev:api                            # API on http://localhost:3001/api/v1
pnpm dev:web                            # web app on http://localhost:4201 (proxies /api)
```

Check it: `curl http://localhost:3001/api/v1/health`. Create the first account with
`pnpm --filter @buildflow/api cli:create-owner --email you@example.com --name "Your Name"`
and open the printed link on the web app to set its password.

## Running the whole system in containers

```bash
cp deploy/.env.example deploy/.env      # set the three passwords
pnpm stack:up                           # builds images, migrates, starts db, api and web
curl http://127.0.0.1:8180/api/v1/health
```

Installation, HTTPS, upgrades and backups: [`deploy/README.md`](deploy/README.md).

## Common commands

| Command                                                                      | What it does                                         |
| ---------------------------------------------------------------------------- | ---------------------------------------------------- |
| `pnpm check`                                                                 | Everything CI runs except integration tests          |
| `pnpm build` / `lint` / `typecheck` / `test`                                 | Run across all packages                              |
| `pnpm test:e2e`                                                              | API integration tests against `TEST_DATABASE_URL`    |
| `pnpm test:browser`                                                          | Browser tests (Playwright), see below                |
| `pnpm format`                                                                | Format with Prettier                                 |
| `pnpm db:up` / `db:down`                                                     | Start or stop the development database               |
| `pnpm db:migrate` / `db:revert`                                              | Apply all migrations or revert the last one          |
| `pnpm stack:up` / `stack:down` / `stack:logs` / `stack:ps`                   | Run the whole system in containers                   |
| `pnpm --filter @buildflow/api migration:create src/database/migrations/Name` | New migration (then add it to `migrations/index.ts`) |

## Browser tests

Playwright drives the real web app in Chromium (`apps/web/e2e/`). Install the browser once:

```bash
pnpm --filter @buildflow/web exec playwright install chromium
# or use an installed Chrome: E2E_BROWSER_CHANNEL=chrome
```

- `ui` and `phone` projects: the app (`ng serve`, started automatically) against a scripted API
  in `e2e/fixtures/api.json`. No database needed. They cover sign-in, notes, offline drafts
  and sync, PDF downloads, and phone-width layout.
- `stack` project: a running installation, read-only. It signs in, opens quotations and cost
  estimates, and checks that the downloaded PDFs are real. Skipped without credentials:

```bash
E2E_BASE_URL=http://127.0.0.1:8180 E2E_EMAIL=you@example.hu E2E_PASSWORD=… \
  pnpm test:browser --project=stack
```

## Ports

| Service                          | Port |
| -------------------------------- | ---- |
| PostgreSQL (development)         | 5433 |
| API (development)                | 3001 |
| Web (development)                | 4201 |
| Full stack in containers (`web`) | 8180 |
