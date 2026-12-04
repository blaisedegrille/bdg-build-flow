# 0001. Foundational architecture decisions

**Status:** Accepted · **Date:** 2026-12-04

## Context

`docs/architecture.md` (based on the spec in `initial-plan.md`) listed 13 decisions to settle
before Phase 0. The product owner approved the recommended defaults on 2026-12-04. Four
decisions had no single recommendation; the defaults chosen for them are marked
_(default, revisit if needed)_.

## Decision

1. **Workspace:** a pnpm monorepo (`apps/api`, `apps/web`, `packages/contracts`) without Nx.
   `@buildflow/contracts` holds types and constants shared by the API and the web app.
2. **Database:** PostgreSQL 18, primary keys `uuid DEFAULT uuidv7()`.
3. **Revisions:** quotations and cost estimates are each a logical record plus immutable
   revisions. A sent quotation revision or a finalized estimate revision never changes.
4. **Employees are separate from users.** People who work and cost money are `employees`;
   people who log in are `users`, optionally linked to one employee.
5. **Single actual-cost ledger:** `project_cost_entries` is the only source of actual project
   cost, fed by inventory issues and returns, approved work reports, project-allocated expense
   lines, equipment service records and adjustments. Warehouse purchases are not project cost
   until issued. Work-report materials are informational by default. Each source can be
   posted once (unique `(source_type, source_id)`).
6. **Inventory valuation:** weighted average cost.
7. **Change orders** are quotations with `kind = change_order | reduction` on the same project.
8. **Cost estimate recalculation** _(default, revisit if needed)_: the server alone
   recalculates; the editor sends each change and shows the returned totals. A shared
   client-side preview package is reconsidered in Phase 3c if latency is a problem.
9. **VAT rounding** _(default, revisit if needed)_: VAT is calculated and rounded per line
   (half-up, 2 decimals); document totals are sums of rounded lines.
10. **PDF engine** _(default, revisit if needed)_: headless Chromium rendering HTML templates,
    for typography and Hungarian characters.
11. **i18n** _(default, revisit if needed)_: Angular's built-in `@angular/localize`, one build
    per language, Hungarian first. No runtime translation library.
12. **No legal invoicing inside BuildFlow.** Outgoing invoices are recorded, or issued through
    provider integrations (Számlázz.hu, Billingo), which handle NAV Online Számla reporting.
13. **Roadmap order:** master data and the norm library come before cost estimation; the
    cost ledger is built together with inventory (Phase 4).

## Consequences

- The data model in `docs/architecture.md` section 4 is the reference for migrations.
- Financial and inventory tables are append-only and corrected with reversal rows.
- Defaults 8 to 11 can change cheaply until their phase starts; record any change as a new ADR.
