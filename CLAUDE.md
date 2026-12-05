# BuildFlow: notes for coding agents

Read `docs/architecture.md` (the agreed design) and `docs/adr/` before changing structure,
the data model or business rules. `initial-plan.md` is the product specification.

## Working rules

- Work phase by phase (`docs/architecture.md` section 8). Explain the plan before a major
  change and ask before changing the architecture, the data model or business behaviour.
- Never claim a check passed unless it was run. `pnpm check` runs format, build, lint,
  type-check and unit tests; `pnpm test:e2e` needs PostgreSQL (`pnpm db:up`);
  `pnpm test:browser` runs Playwright (`apps/web/e2e/`, scripted API, no database).
- No new dependencies without a reason; prefer first-party NestJS/Angular packages.

## Conventions

- API is ESM: relative imports end in `.js`; use `import.meta.dirname`. Tests use Vitest
  (`vi.fn()`), beside the code as `*.spec.ts`; integration tests in `apps/api/test/`.
- All endpoints live under `/api/v1` (`configureApp` in `apps/api/src/app.setup.ts`).
- Types shared with the web app go in `packages/contracts` (rebuild it after changes).
- Database: hand-written migrations, appended to `apps/api/src/database/migrations/index.ts`;
  never `synchronize`. snake_case names, plural tables, `uuidv7()` keys, `NUMERIC` for money
  and quantities, decimals as strings in JSON. Ledgers are append-only.
- Money maths happens only in the backend with `decimal.js`, never JS floating point.
- Angular: standalone components, `bf-` selector prefix, OnPush, signals for local UI state,
  NgRx for shared state, typed Reactive Forms, lazy feature routes.
