# 0002. Toolchain and local environment

**Status:** Accepted · **Date:** 2026-12-04

## Context

Phase 0 scaffolding found newer major versions than the architecture proposal assumed
(it named TypeORM 0.3.x, Jest and Testcontainers). The development machine's Docker socket
is not available to the coding agent, and ports 5432, 3000 and 4200 are used by other projects.

## Decision

- **Versions (pinned by the lockfile):** Node.js 24 LTS, pnpm 12, TypeScript 6.0 (the newest
  release Angular 22 and the Nest CLI support), NestJS 12, Angular 22, TypeORM 1.x,
  PostgreSQL 18.
- **Module system:** the API is ESM (NestJS 12 default): relative imports end in `.js`,
  use `import.meta.dirname` instead of `__dirname`.
- **Tests:** Vitest everywhere (the NestJS 12 and Angular 22 default). Unit tests sit beside the
  code as `*.spec.ts`; API integration tests are `apps/api/test/*.e2e-spec.ts`.
- **Integration tests use a real PostgreSQL 18 database** given by `TEST_DATABASE_URL`
  (locally the `buildflow_test` database from `deploy/compose.dev.yaml`; in CI a service
  container), instead of Testcontainers.
- **Linting:** oxlint (type-aware) for the API and contracts; angular-eslint for the web app,
  because it also checks templates and accessibility. Prettier formats everything.
- **Migrations:** hand-written TypeORM migrations, listed explicitly in
  `apps/api/src/database/migrations/index.ts`, run from compiled output as the schema owner
  role. `synchronize` is never enabled.
- **Two database roles:** `buildflow_owner` (DDL, migrations) and `buildflow_app` (data access
  only, used by the running API).
- **Local ports:** PostgreSQL 5433, API 3001, web 4201.
- **No external telemetry:** the NestJS template's `@nestjs/observe` (a hosted telemetry
  service) was removed. Each installation keeps its data to itself; structured logging comes
  in Phase 1.

## Consequences

- Upgrading TypeScript past 6.0 waits for Angular and the Nest CLI to support it.
- Running integration tests needs a reachable PostgreSQL 18; `pnpm db:up` provides one.
