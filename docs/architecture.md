# BuildFlow: architecture proposal

**Status:** Proposal, awaiting approval · **Based on:** `initial-plan.md` (spec v1.0) · **Date:** 2026-12-04

## 1. Current repository and technology stack

**The repository is empty.** It has one file, `initial-plan.md` (the 2,146-line spec), and the `main` branch has no commits.

Here is what was found for each item in spec §30 Step 1:

| Check | Finding |
|---|---|
| Angular version, NestJS version, ORM | None. No `package.json` exists. |
| PostgreSQL configuration, authentication, NgRx, Angular Material | None |
| Reusable components, coding conventions | None |

What this means:

- Nothing is in place yet, so there is nothing to preserve or migrate. "Do not replace working infrastructure" doesn't apply here.
- Every convention will be new, so it should be written down early (short decision records in `docs/adr/`) for future sessions to follow.
- **ORM: TypeORM**, which the spec allows when no ORM is present.

**Proposed stack.** Each version will be the current stable one when we scaffold, then pinned:

| Layer | Choice | Notes |
|---|---|---|
| Runtime | Node.js 24 LTS | |
| Backend | NestJS (current major), TypeORM (current major), `class-validator`, `@nestjs/swagger`, `nestjs-pino`, `@nestjs/throttler`, `helmet`, `@nestjs/schedule`, `@nestjs/event-emitter` | All standard parts of the NestJS ecosystem |
| Transactions | `@nestjs-cls/transactional` (TypeORM adapter) | Without it, every service call has to pass an `EntityManager` along by hand. That is the most common TypeORM bug source. |
| Decimal maths | `decimal.js` | Authoritative for all money and quantity maths |
| Database | PostgreSQL 18 | Built-in `uuidv7()` keeps primary-key indexes in time order. Also uses `NULLS NOT DISTINCT`, exclusion constraints, `pg_trgm` and `unaccent`. |
| Frontend | Angular (current), standalone components, typed Reactive Forms, Angular Material (M3), classic NgRx (`store`, `effects`, `entity`, `router-store`), SCSS, `@angular/service-worker` | |
| PDF | Headless Chromium (Playwright/Puppeteer) rendering HTML templates | Best typography and Hungarian accented characters (ő, ű). The cost is a bigger image. `pdfmake` is a lighter alternative. **Decision needed.** |
| Excel | `exceljs` | |
| Deployment | Docker Compose per client: `nginx` (serves Angular, proxies `/api`), `api`, `postgres`, file volume | Same origin, so cookies stay simple |

**Repository layout.** pnpm workspaces, without Nx, to avoid an extra dependency:

```text
buildflow/
├── apps/api/                # NestJS
├── apps/web/                # Angular
├── packages/contracts/      # shared TS: enums, permission keys, DTO interfaces, API envelope types
├── deploy/                  # docker-compose, nginx.conf, .env templates, backup scripts
└── docs/adr/                # architecture decision records
```

---

## 2. Backend module architecture

### 2.1 Layering

Dependencies only point downward, and no module may import upward. Cycles are blocked by convention and by `madge` in CI.

```text
L5  Read side       dashboard, reports                      (query-only; nothing depends on them)
L4  Orchestration   work-reports, expenses, project-setup    (use cases that touch several modules)
L3  Business core   projects, quotations, cost-estimation, inventory, equipment, tasks, calendar,
                    payments/invoicing
L2  Ledgers/master  cost-ledger, customers, suppliers, employees, material-catalog, norm-library,
                    company-settings, reference-data (units, VAT rates, statuses)
L1  Platform        auth, access-control, audit(activity-log), files/storage, numbering,
                    notifications, pdf, pricing-engine, common, config, database
```

### 2.2 How modules talk to each other

- **Consistency-critical side effects use direct service calls inside one transaction.** For example, `WorkReportsService.approve()` calls `CostLedgerService.postLabor()` and, if enabled, `InventoryService.issue()`, all in a single transaction.
- **Non-critical reactions use domain events after commit** (notifications, activity feed, cache invalidation). An event handler must never be the only thing that writes financial data.
- **An outbox table** (`outbox_events`) prepares for future email, push and invoicing integrations without coupling to them now.

### 2.3 Inside one module

```text
modules/quotations/
├── quotations.module.ts
├── controllers/            # HTTP only: map DTO → command, call service
├── application/            # use-case services (transactions, permission-scoped queries)
├── domain/                 # pure TS: state machines, calculators, invariants (unit-test target)
├── entities/
├── dto/                    # request/response DTOs (implement packages/contracts interfaces)
├── repositories/           # custom query builders for lists/filters
└── index.ts                # public API: only services/types other modules may use
```

### 2.4 Shared platform pieces

| Piece | Content |
|---|---|
| `pricing-engine` | The only place where line, VAT, discount and estimate calculations happen. Pure functions on `Decimal`, versioned (`calc_engine_version` is stored on each document). |
| `numbering` | Human-readable sequences per document type and year (e.g. `AJ-2026-0012`), using row-locked counters |
| `access-control` | Permission registry, guards, and the data-scope policy (`ProjectAccessPolicy`) |
| API conventions | URI versioning `/api/v1`. Lists return `{ data, meta: { page, pageSize, total } }`. Errors use RFC 9457 `problem+json` with a `traceId`. Sorting uses `sort=-createdAt,name`. `ValidationPipe` runs with whitelist, forbid-non-whitelisted and transform. |
| Decimals on the wire | **Always JSON strings** (`"12345.50"`). The `pg` driver already returns `NUMERIC` as a string; a TypeORM transformer converts to `Decimal`. |

---

## 3. Angular feature architecture

```text
apps/web/src/app/
├── core/
│   ├── auth/            # AuthApi, in-memory access token, silent refresh, single-flight refresh
│   ├── interceptors/    # api-base-url, auth (Bearer + 401 retry), error→problem mapping, request-id
│   ├── guards/          # authGuard, permissionGuard (canMatch), unsavedChangesGuard
│   ├── layout/          # shell: sidenav, topbar, breadcrumbs, notification center, user menu
│   ├── theming/         # BrandingService → CSS vars / --mat-sys-* tokens; light/dark/system
│   ├── i18n/
│   └── pwa/             # SW update prompt, online/offline status, sync queue (IndexedDB)
├── shared/
│   ├── ui/              # bf-data-table (server-side datasource), page-header, empty-state,
│   │                    # confirm-dialog, status-chip, money/quantity display, file-uploader (camera)
│   ├── forms/           # decimal-input (string-based ControlValueAccessor), customer-picker,
│   │                    # material-picker, unit-select, vat-select, address-form, date-range
│   ├── directives/      # *bfHasPermission
│   └── pipes/           # money (HUF, "1 234 567 Ft"), quantity+unit, date (YYYY.MM.DD.)
├── store/               # root state: auth, session/permissions, company+branding, notifications, router, ui
└── features/<feature>/
    ├── data-access/     # <feature>.api.ts, store/ (createFeature, createActionGroup, effects, selectors), models
    ├── pages/           # routed containers (list, detail, form)
    ├── ui/              # presentational components (inputs/outputs only)
    ├── <feature>.routes.ts   # lazy; provideState/provideEffects at route level
    └── index.ts         # public API: data-access + ui only
```

**Rules for features:**

- A feature may import another feature's `data-access` and `ui` through its `index.ts`, but never its pages.
- The project detail tabs (tasks, work reports, expenses and so on) are lazy child routes. They reuse the tasks and work-reports data-access with a `projectId` filter instead of copying code.

**NgRx scope:**

- **In NgRx:** auth and session, effective permissions, company and branding, notifications, list query state (synced to URL query parameters) with entity caches, and the open cost-estimate editor (normalized sections, items and component lines).
- **Not in NgRx:** form field values and short-lived UI state. Those use component signals.
- No `@ngrx/signals`, because the spec forbids a second state solution.

**Financial calculations in the UI.** The cost-estimate editor needs quick feedback. Each edit is sent to the API, which recalculates the affected item, section and totals and returns them. **Alternative (decision needed):** put `pricing-engine` in `packages/` so Angular can show an instant, non-authoritative preview using the *same* code. The backend still recalculates on save. That isn't "independent logic", but it does add complexity.

**Theming:** Angular Material M3 with runtime overrides of `--mat-sys-*` tokens taken from the company's brand colours. The branding settings page checks colour contrast (WCAG AA) before saving, so a poorly chosen brand colour can't make the UI unreadable.

---

## 4. PostgreSQL database schema proposal

### 4.0 The value chain: how quotations, estimates, projects, actual expenses and inventory fit together

This is the core design decision. There are **five separate value layers**. Each one **copies** figures from the previous layer at a defined moment, never through live references, and keeps a foreign key back to its source for traceability:

```text
 ① ESTIMATE (internal)          ② OFFER / CONTRACT (external)       ③ PLAN (baseline)
 cost_estimate_revisions   ──►  quotation_revisions           ──►  project_budgets (+lines)
 detailed cost + margin   copy  customer-facing price  on accept   planned cost by category/phase
 (optional)               items contract value = Σ accepted        project_material_requirements
                                original + change orders
                                                                        │ compare
 ④ ACTUALS (single ledger)  ◄── inventory_movements (issue/return to project)
 project_cost_entries        ◄── work_report_entries (approved → labor)
 append-only, signed, net    ◄── work_report_equipment (internal equipment usage)
                             ◄── expense_lines allocated to a project (direct purchases, subcontract)
                             ◄── equipment_service_records attributed to a project
                             ◄── manual adjustments (reversal rows, never edits)

 ⑤ INCOME                     invoices (outgoing; issued via provider) + payments
```

**Rules that prevent double counting:**

1. A material purchase **into a warehouse** is inventory value, not project cost. It becomes project cost **only when issued** to a project (`issue_to_project`), and a return reverses that.
2. A material purchase **delivered directly to the site** (very common: a hardware-store receipt) goes on the expense line straight to the project. It creates no stock movement.
3. Materials listed on a **work report** are information only by default, because they were already issued. An installation setting `work_reports.material_consumption_mode = issue_on_approval` makes approval create the issue movement instead. One mode per installation, never both.
4. Every posting into `project_cost_entries` carries `(source_type, source_id)` with a **partial unique index**, so the same source can't be posted twice.
5. All profitability figures are **net of VAT**. VAT passes through, and reverse charge makes gross figures misleading.

### 4.1 Conventions

| Topic | Rule |
|---|---|
| Naming | `snake_case`, plural table names |
| Primary keys | `uuid DEFAULT uuidv7()`. Exception: `activity_logs` uses `bigint identity` because it is write-heavy. |
| Audit columns | `created_at timestamptz`, `updated_at timestamptz`, `created_by uuid → users`, `updated_by uuid → users` |
| Optimistic locking | A `version int` column on editable aggregates. Needed for concurrent edits and offline conflict detection. |
| Soft delete | `deleted_at` **only** on customers, suppliers, projects, documents, and never-sent quotations. Ledgers (movements, cost entries, payments, activity) are **append-only** and corrected with reversal rows. The app's database role gets `INSERT`/`SELECT` only on those tables. |
| Status columns | `text` with `CHECK` for fixed workflows (quotation, work report, task); easier to migrate than PG enums. **Lookup tables** for configurable lists (project statuses, units, VAT rates, categories). Configurable statuses carry a fixed `category` that the code relies on, so renaming a status never breaks logic. |
| Numeric types | Money `NUMERIC(15,2)`. Unit prices and rates `NUMERIC(15,4)`. Quantities `NUMERIC(15,4)`. Norms `NUMERIC(12,6)`. Percentages `NUMERIC(7,4)` stored as a percent (`27.0000`). Hours `NUMERIC(8,2)`. |
| Rounding | Round half-up to 2 decimals at **line level**; document totals are sums of rounded lines. Intermediate values (required quantity, hours) keep full precision. **Decision needed:** VAT per line (the spec implies this) or per VAT-rate group. |
| Hungarian search | `pg_trgm` GIN index on `immutable_unaccent(lower(name))`, so "kovacs" finds "Kovács" |
| Snapshots | Customer and company details printed on issued documents are stored as `jsonb`. Prices, VAT rates and units are copied as columns into document lines. |
| Migrations | TypeORM migrations, written by hand and reviewed. `synchronize: false` always. A forward-only policy, because many independent installations will upgrade. |

### 4.2 Identity and access

```text
users                 id, email citext UQ, password_hash, full_name, employee_id → employees UQ NULL,
                      is_active, must_change_password, failed_login_count, locked_until,
                      last_login_at, password_changed_at, audit, version
roles                 id, key UQ, name, description, is_system bool, audit
permissions           id, key UQ ('quotations.approve'), module, description      -- synced from code registry
role_permissions      PK(role_id, permission_id), scope CHECK IN ('own','assigned','all') DEFAULT 'all'
user_roles            PK(user_id, role_id)
user_sessions         id, user_id, family_id, token_hash UQ, parent_id, expires_at, revoked_at,
                      revoke_reason, rotated_at, ip inet, user_agent, created_at, last_used_at
                      IDX(user_id), IDX(family_id)
password_tokens       id, user_id, token_hash UQ, purpose CHECK IN ('reset','invite'), expires_at, used_at
user_preferences      user_id PK, theme CHECK IN ('light','dark','system'), language, ui_settings jsonb
```

### 4.3 Company, configuration and reference data

```text
company_profile       id smallint PK CHECK(id=1)  -- single row
                      legal_name, short_name, tax_number, eu_vat_number, registration_number,
                      address_*, phone, email, website, bank_account,
                      logo_file_id, default_currency char(3), default_vat_rate_id, default_language,
                      date_format, number_format, measurement_system,
                      default_quotation_terms, default_payment_terms, payment_due_days, quotation_validity_days,
                      primary_color, secondary_color, accent_color, default_theme, login_image_file_id, login_tagline
app_settings          key text PK, value jsonb, updated_at, updated_by   -- validated by a code schema
                      (inventory.allow_negative_stock, inventory.valuation, work_reports.material_consumption_mode, …)
units                 id, code UQ ('m2','kg','l','db','fm','h','klt'), name, symbol, dimension, allows_decimal, is_active
vat_rates             id, code UQ ('27','18','5','0','AAM','TAM','FAD'), label, rate_percent NUMERIC(7,4),
                      kind CHECK IN ('standard','reduced','zero','exempt','reverse_charge'), valid_from, valid_to, is_active
number_sequences      PK(key, period), prefix, next_value, padding          -- SELECT … FOR UPDATE
```

`FAD` (reverse charge, *fordított adózás*) is needed because **reverse-charge VAT applies to many construction services in Hungary**. VAT therefore can't be modelled as just a percentage.

### 4.4 Parties

```text
customers             id, type CHECK IN ('individual','company'), name, tax_number, eu_vat_number,
                      registration_number, email, phone, billing_address_*, notes, is_active,
                      deleted_at, audit, version
                      IDX gin_trgm(unaccent(name)); partial UQ(normalized tax_number) WHERE tax_number IS NOT NULL AND deleted_at IS NULL
customer_contacts     id, customer_id → customers ON DELETE CASCADE, name, role, email, phone, is_primary
                      partial UQ(customer_id) WHERE is_primary
suppliers             id, name, kind CHECK IN ('supplier','subcontractor','rental','service'), tax_number,
                      contact_name, email, phone, address_*, notes, is_active, deleted_at, audit
employees             id, full_name, trade, phone, email, employment_type, is_active, hired_on, left_on, audit
employee_cost_rates   id, employee_id, hourly_cost NUMERIC(15,4), valid_from date, valid_to date NULL
                      EXCLUDE USING gist (employee_id WITH =, daterange(valid_from, valid_to) WITH &&)
```

> **Gap in the spec:** it mixes up "users" (people who log in) and "employees" (people who do the work and cost money). Many site workers will never have a login. Work reports, project members, phase assignees and task assignees therefore point to `employees`, and a user is optionally linked to one employee.

### 4.5 Projects

```text
project_statuses      id, key UQ, name, category CHECK IN ('lead','pre_contract','contracted','active',
                      'on_hold','closed','cancelled'), color, sort_order, is_system, is_active
projects              id, project_no UQ, name, description, customer_id → customers RESTRICT NOT NULL,
                      site_address_*, site_contact_name/phone/email, manager_employee_id → employees,
                      status_id → project_statuses, priority CHECK, planned_start, planned_end,
                      actual_start, actual_end, currency, deleted_at, audit, version
                      CHECK(planned_end >= planned_start); IDX(customer_id), IDX(status_id), IDX(manager_employee_id)
project_members       PK(project_id, employee_id), project_role, assigned_from, assigned_to
project_status_history id, project_id, from_status_id, to_status_id, changed_by, changed_at, comment
phase_templates       id, name UQ, description, sort_order, is_active
project_phases        id, project_id → projects CASCADE, name, description, sort_order,
                      responsible_employee_id, status CHECK, planned_start/end, actual_start/end,
                      phase_template_id NULL; UQ(id, project_id)  -- target for composite FKs
project_phase_members PK(phase_id, employee_id)
project_budgets       id, project_id, version_no, status CHECK IN ('active','superseded'),
                      source_type CHECK IN ('cost_estimate','quotation','manual'),
                      source_ce_revision_id NULL, reason, created_by, created_at
                      UQ(project_id, version_no); partial UQ(project_id) WHERE status='active'
project_budget_lines  id, budget_id, phase_id NULL, category CHECK IN ('material','labor','equipment',
                      'subcontract','other','overhead'), amount_net NUMERIC(15,2)
                      UQ NULLS NOT DISTINCT (budget_id, phase_id, category)
notes                 id, entity_type CHECK IN ('project','customer'), entity_id, body, is_pinned, audit
```

- The **composite FK pattern** `(phase_id, project_id) → project_phases(id, project_id)` is used on tasks, work reports, cost entries and requirements. It guarantees at database level that a phase belongs to the same project as the row that references it.
- Planned budget and actual cost are **not stored on `projects`**. They are calculated from `project_budget_lines` and `project_cost_entries`. A cached summary can be added later if it proves necessary.

### 4.6 Quotations (a logical quotation plus immutable revisions)

```text
quotations            id, quotation_no UQ, customer_id NOT NULL, project_id NULL,
                      kind CHECK IN ('original','change_order','reduction') DEFAULT 'original',
                      title, current_revision_id → quotation_revisions (DEFERRABLE),
                      accepted_revision_id NULL, status (mirror of current revision), deleted_at, audit
quotation_revisions   id, quotation_id, revision_no, UQ(quotation_id, revision_no),
                      status CHECK IN ('draft','sent','viewed','accepted','rejected','expired','cancelled','superseded'),
                      title, description, notes, payment_terms, issue_date, valid_until, currency,
                      discount_type CHECK IN ('none','percent','amount'), discount_value,
                      net_total, discount_total, vat_total, gross_total,
                      customer_snapshot jsonb, company_snapshot jsonb,
                      source_ce_revision_id → cost_estimate_revisions NULL,
                      issued_document_id NULL, calc_engine_version,
                      sent_at, viewed_at, decided_at, decided_by, decision_note,
                      public_token_hash NULL (future e-acceptance), locked_at, audit, version
                      partial UQ(quotation_id) WHERE status='accepted'; CHECK(valid_until >= issue_date)
quotation_items       id, revision_id → CASCADE, sort_order, category CHECK IN ('labor','material','service','other') NULL,
                      description, quantity, unit_id, unit_code, unit_price, discount_percent,
                      vat_rate_id, vat_rate_code, vat_rate_percent,       -- snapshots
                      net_amount, vat_amount, gross_amount,
                      source_ce_section_id NULL, source_ce_item_id NULL
```

**Immutability:**

- A revision can be edited only while it is `draft`.
- Sending it sets `locked_at`, stores the customer and company snapshots, and keeps the rendered PDF as an immutable document (with a checksum) as evidence.
- Editing a sent quotation **creates revision n+1** and marks the old one `superseded`.
- This is enforced in the service **and** by a trigger that rejects changes to items of a locked revision, as defence in depth.

### 4.7 Cost estimation

**Norm library** (reusable master data):

```text
work_categories            id, parent_id self, code, name, sort_order, is_active; UQ NULLS NOT DISTINCT(parent_id, code)
labor_categories           id, code UQ, name, is_active
labor_rates                id, labor_category_id, hourly_rate NUMERIC(15,4), valid_from; UQ(labor_category_id, valid_from)
equipment_rate_cards       id, name, equipment_category_id NULL, rate_basis CHECK IN ('hour','day','unit'), rate, valid_from
work_item_templates        id, code UQ, name, description, work_category_id, unit_id, additional_unit_cost, notes, is_active
work_item_template_materials  id, template_id, material_id, norm_qty NUMERIC(12,6), waste_pct; UQ(template_id, material_id)
work_item_template_labor      id, template_id, labor_category_id, norm_hours NUMERIC(12,6)
work_item_template_equipment  id, template_id, rate_card_id, usage_norm NUMERIC(12,6)
```

**Estimate documents** (copied from templates when used, never linked live):

```text
cost_estimates             id, estimate_no UQ, name, customer_id NULL, project_id NULL,
                           current_revision_id, audit
cost_estimate_revisions    id, cost_estimate_id, revision_no, UQ(cost_estimate_id, revision_no),
                           status CHECK IN ('draft','finalized','superseded','archived'),
                           currency, vat_rate_id + vat_rate_percent snapshot,
                           material_cost, labor_cost, equipment_cost, other_direct_cost, direct_cost,
                           indirect_cost, overhead_cost, total_cost, profit, net_price, vat_amount, gross_price,
                           total_labor_hours, calc_engine_version, calculated_at,
                           finalized_at, finalized_by, audit, version
ce_sections                id, revision_id, parent_id self, code, name, work_category_id NULL, sort_order, subtotal
ce_items                   id, revision_id, section_id, code, name, description, unit_id, unit_code,
                           quantity, pricing_mode CHECK IN ('components','manual'),
                           unit_labor_cost, unit_material_cost, unit_machine_cost, unit_additional_cost,
                           total_labor_cost, total_material_cost, total_machine_cost, total_additional_cost,
                           total_cost, labor_hours, template_id NULL, notes, sort_order
ce_item_materials          id, item_id CASCADE, material_id NULL, name, unit_code,              -- snapshots
                           norm_qty, waste_pct, required_qty,                                -- = qty × norm × (1+waste%)
                           unit_price, price_source CHECK IN ('catalog','supplier','manual'),
                           supplier_id NULL, price_captured_at, total_cost
ce_item_labor              id, item_id, labor_category_id NULL, name, norm_hours, hourly_rate, total_hours, total_cost
ce_item_equipment          id, item_id, rate_card_id NULL, name, rate_basis, usage_mode CHECK IN ('per_unit','fixed'),
                           usage_qty, rate, total_cost
ce_cost_additions          id, revision_id, sort_order, kind CHECK IN ('indirect','overhead','transport',
                           'waste_management','logistics','administrative','risk','profit'),
                           cost_class CHECK IN ('indirect','overhead','profit'),
                           method CHECK IN ('percent','fixed'),
                           base CHECK IN ('direct','material','labor','equipment','running_total'),
                           percent NULL, fixed_amount NULL, calculated_amount
```

- **"Configurable formulas"** are handled by an *ordered list of additions*, each with an explicit base. A free-form formula engine is **not** recommended: it would bring scope creep, testing problems and risk.
- A finalized revision is immutable. Material prices are copied when a line is added. A "refresh prices from catalogue" action exists, but only for drafts and only when the user runs it.
- `calc_engine_version` stops historical estimates from changing value after an engine upgrade.

### 4.8 Materials and suppliers

```text
material_categories   id, parent_id self, name, sort_order; UQ NULLS NOT DISTINCT(parent_id, name)
materials             id, sku UQ, name, description, category_id, unit_id, is_stock_tracked bool,
                      default_supplier_id NULL, current_purchase_price, default_selling_price,
                      min_stock_level, is_active, audit, version; IDX gin_trgm(name)
supplier_materials    id, supplier_id, material_id, supplier_sku, pack_size, lead_time_days, is_preferred
                      UQ(supplier_id, material_id)
material_prices       id, material_id, supplier_id NULL, price_type CHECK IN ('purchase','selling'),
                      unit_price NUMERIC(15,4), currency, valid_from timestamptz,
                      source CHECK IN ('manual','receipt','expense','import'), source_ref_id NULL, created_by, created_at
                      IDX(material_id, price_type, valid_from DESC)   -- append-only history
```

### 4.9 Inventory

```text
warehouses                 id, code UQ, name, address, is_default, is_active
inventory_stocks           PK(material_id, warehouse_id), qty_on_hand, qty_reserved CHECK(>=0),
                           avg_unit_cost NUMERIC(15,4), stock_value NUMERIC(15,2), updated_at, version
                           -- calculated from the ledger; written only by InventoryService
inventory_movements        id, movement_no UQ, movement_type CHECK IN ('opening','receipt','issue_to_project',
                           'return_from_project','transfer_out','transfer_in','adjustment_in','adjustment_out',
                           'waste'), material_id, warehouse_id, qty_delta CHECK(<>0), qty_after,
                           unit_cost, total_cost, project_id NULL, phase_id NULL, transfer_group_id NULL,
                           expense_line_id NULL, work_report_id NULL, reversal_of_id UQ NULL,
                           reason_code, notes, occurred_at, created_by, created_at       -- append-only
                           CHECK sign matches type; CHECK (movement_type IN ('issue_to_project','return_from_project')) = (project_id IS NOT NULL)
                           IDX(material_id, warehouse_id, occurred_at), IDX(project_id) WHERE project_id IS NOT NULL
material_reservations      id, project_id, phase_id NULL, material_id, warehouse_id, qty_reserved, qty_fulfilled,
                           status CHECK IN ('active','fulfilled','released'), requirement_id NULL, audit
project_material_requirements  id, project_id, phase_id NULL, material_id NULL, name, unit_code,
                           planned_qty, planned_unit_cost, planned_total, budget_id,
                           source_type CHECK IN ('cost_estimate','manual'), source_ce_item_material_id NULL
```

- **Valuation: weighted average cost.** Each receipt updates `avg_unit_cost`, and issues are costed at the current average. FIFO is much more complex and seldom needed here. **Decision needed.**
- **Concurrency:** the stock row is locked with `SELECT … FOR UPDATE`, always in `(material_id, warehouse_id)` order to avoid deadlocks. Then the movement is inserted and the stock updated, in one transaction.

### 4.10 Equipment

```text
equipment_categories       id, parent_id NULL, name, default_rate_card_id NULL
equipment                  id, internal_code UQ, name, category_id, manufacturer, model,
                           serial_number (partial UQ WHERE NOT NULL), purchase_date, purchase_price,
                           condition CHECK, status CHECK IN ('available','assigned','in_maintenance','in_repair','retired','lost'),
                           home_warehouse_id NULL, storage_location, internal_hourly_rate, internal_daily_rate,
                           qr_token UQ, notes, audit, version
equipment_assignments      id, equipment_id, project_id NULL, employee_id NULL, CHECK(project_id IS NOT NULL OR employee_id IS NOT NULL),
                           assigned_at, expected_return_at, returned_at NULL, condition_out, condition_in,
                           transferred_from_id NULL, notes, created_by
                           partial UQ(equipment_id) WHERE returned_at IS NULL; CHECK(returned_at >= assigned_at)
equipment_maintenance_plans id, equipment_id, name, interval_days NULL, interval_hours NULL, last_done_at, next_due_at, is_active
equipment_service_records  id, equipment_id, plan_id NULL, kind CHECK IN ('maintenance','repair','inspection','damage_report'),
                           status CHECK, reported_at, performed_at, description, cost_net, supplier_id NULL,
                           project_id NULL, expense_id NULL, performed_by
```

### 4.11 Tasks, calendar and work reports

```text
tasks                      id, project_id NULL, phase_id NULL, FK(phase_id, project_id) → project_phases(id, project_id),
                           title, description, status CHECK IN ('todo','in_progress','review','completed','cancelled'),
                           priority, start_date, due_date, completed_at, board_rank text, audit, version
                           IDX(project_id, status), IDX(due_date) WHERE status NOT IN ('completed','cancelled')
task_assignees             PK(task_id, employee_id)
task_checklist_items       id, task_id, text, is_done, done_by, done_at, sort_order
task_comments              id, task_id, author_user_id, body, created_at, edited_at, deleted_at
calendar_events            id, type CHECK IN ('site_visit','meeting','deadline','other'), title, description,
                           starts_at, ends_at, all_day, location, project_id NULL, customer_id NULL, audit
                           CHECK(ends_at >= starts_at)
calendar_event_attendees   PK(event_id, employee_id)
work_reports               id, project_id NOT NULL, phase_id NULL (composite FK), report_date date, description,
                           status CHECK IN ('draft','submitted','approved','rejected'),
                           client_ref uuid UQ NULL (offline idempotency), submitted_at/by, reviewed_at/by,
                           rejection_reason, costs_posted_at, audit, version
work_report_entries        id, work_report_id, employee_id, start_at, end_at, break_minutes, hours,
                           hourly_cost_snapshot NULL, labor_cost NULL           -- set on approval
                           CHECK(end_at > start_at), CHECK(break_minutes >= 0)
work_report_materials      id, work_report_id, material_id NULL, description, quantity, unit_code,
                           warehouse_id NULL, inventory_movement_id NULL
work_report_equipment      id, work_report_id, equipment_id, usage_hours, rate_snapshot, cost
```

The calendar is a **combined view**: a `UNION` query over events, tasks, project and phase dates, maintenance due dates and assignments. It does not copy that data into `calendar_events`, so there is nothing to keep in sync.

### 4.12 Finance

```text
expenses                   id, expense_no UQ, supplier_id NULL, document_number, document_date, fulfilment_date,
                           due_date, currency, total_net, total_vat, total_gross,
                           status CHECK IN ('draft','posted','voided'), payment_status CHECK, file_document_id NULL,
                           voided_by_expense_id NULL, notes, audit
                           partial UQ(supplier_id, document_number) WHERE status <> 'voided'   -- duplicate-entry guard
expense_lines              id, expense_id, description, material_id NULL, quantity, unit_code, unit_price_net,
                           vat_rate_code, vat_rate_percent, net, vat, gross,
                           allocation CHECK IN ('project','warehouse','overhead'),
                           project_id NULL, phase_id NULL, warehouse_id NULL,
                           cost_category CHECK IN ('material','labor','equipment','subcontract','other')
                           CHECK allocation ↔ target columns consistent
project_cost_entries       id, project_id NOT NULL, phase_id NULL (composite FK), cost_date date,
                           category CHECK IN ('material','labor','equipment','subcontract','other'),
                           amount_net NUMERIC(15,2) (signed), material_id NULL, quantity NULL, unit_code NULL,
                           employee_id NULL, equipment_id NULL,
                           source_type CHECK IN ('inventory_movement','work_report_entry','work_report_equipment',
                           'expense_line','equipment_service','manual_adjustment'), source_id uuid,
                           reversal_of_id UQ NULL, description, created_by, created_at          -- append-only
                           partial UQ(source_type, source_id) WHERE reversal_of_id IS NULL
                           IDX(project_id, category), IDX(project_id, cost_date)
invoices                   id, project_id, customer_id, kind CHECK IN ('advance','partial','final','other'),
                           invoice_number, issue_date, fulfilment_date, due_date, net, vat, gross, currency,
                           status CHECK IN ('draft','issued','cancelled'),
                           provider CHECK IN ('manual','szamlazz_hu','billingo',…), external_id, external_url,
                           cancels_invoice_id NULL, audit
payments                   id, direction CHECK IN ('incoming','outgoing'), project_id NULL, customer_id NULL,
                           supplier_id NULL, invoice_id NULL, expense_id NULL, amount, currency, paid_on,
                           method, reference, reversal_of_id UQ NULL, notes, created_by, created_at
```

`project_cost_entries` is the spec's "FinancialRecords" made concrete. It is the **only** source of actual cost and of material traceability per project.

### 4.13 Documents, notifications and audit

```text
file_objects               id, storage_key UQ, original_name, mime_type, size_bytes, sha256, storage_driver, created_by, created_at
document_categories        id, name, parent_id NULL, allowed_mime_types text[] NULL
documents                  id, category_id, title, description, current_version_id, is_system_generated, deleted_at, audit
document_versions          id, document_id, version_no, file_id, comment, uploaded_by, uploaded_at; UQ(document_id, version_no)
document_links             PK(document_id, entity_type, entity_id), entity_type CHECK IN ('project','customer',
                           'quotation','cost_estimate','supplier','equipment','work_report','task','expense')
                           IDX(entity_type, entity_id)
notifications              id, recipient_user_id, type, title, body, entity_type, entity_id, created_at, read_at,
                           dedupe_key UQ NULL; IDX(recipient_user_id, read_at NULLS FIRST, created_at DESC)
activity_logs              id bigint identity, occurred_at, actor_user_id, action ('quotation.sent'), entity_type,
                           entity_id, project_id NULL, summary, changes jsonb (redacted), request_id, ip inet
                           IDX(entity_type, entity_id, occurred_at DESC), IDX(project_id, occurred_at DESC), BRIN(occurred_at)
outbox_events              id, type, payload jsonb, created_at, processed_at, attempts
```

---

## 5. Entity relationship overview

```text
                     company_profile · app_settings · units · vat_rates · number_sequences

 roles *──* permissions        users 0..1──1 employees ──* employee_cost_rates
   *                             │              │
   └──────* user_roles *─────────┘              ├──* project_members *──┐
                                                ├──* task_assignees     │
 customers 1──* customer_contacts               └──* work_report_entries│
    │1                                                                  │
    ├──* quotations 1──* quotation_revisions 1──* quotation_items       │
    │        │ *0..1           │ 0..1 source_ce_revision                │
    │        ▼                 ▼                                         │
    ├──* projects ◄──── cost_estimates 1──* cost_estimate_revisions     │
    │     1│  │                               1──* ce_sections 1──* ce_items 1──* ce_item_{materials,labor,equipment}
    │      │  └──1 project_statuses           1──* ce_cost_additions
    │      ├──* project_members ────────────────────────────────────────┘
    │      ├──* project_phases 1──* tasks 1──* {checklist, comments}
    │      ├──* project_budgets 1──* project_budget_lines        (PLAN; from CE revision)
    │      ├──* project_material_requirements ──* material_reservations
    │      ├──* work_reports 1──* {entries, materials, equipment}
    │      ├──* project_cost_entries  ◄── inventory_movements | wr_entries | wr_equipment | expense_lines | equipment_service
    │      ├──* invoices 1──* payments
    │      └──* equipment_assignments *──1 equipment 1──* {maintenance_plans, service_records}
    │
 suppliers 1──* supplier_materials *──1 materials *──1 material_categories
    │                                     │1
    └──* expenses 1──* expense_lines      ├──* material_prices (history)
                                          ├──* inventory_stocks *──1 warehouses
                                          └──* inventory_movements *──1 warehouses

 documents 1──* document_versions ; documents *──* {any entity} via document_links
 notifications ──► users ; activity_logs ──► users (+ entity_type/id, project_id)
```

---

## 6. Main business workflows

**State machines:**

| Entity | Transitions |
|---|---|
| Quotation revision | `draft → sent → viewed → accepted / rejected / expired`; also `draft → cancelled`. Any `sent` or `viewed` revision becomes `superseded` when a new revision is created. |
| Cost estimate revision | `draft → finalized → superseded / archived` |
| Work report | `draft → submitted → approved / rejected`, and `rejected → draft` |
| Project | Moves along configurable statuses. Rules use the status *category*. Moving to `closed` checks there are no open reservations or unreturned equipment. |

**W1. Lead to quotation.** Create a customer (inline in the quotation form is allowed). Optionally create a project in a `lead` status. Create a quotation draft (`customer_id` required, `project_id` optional). Add lines; totals are calculated on the server. Send: the revision is locked, snapshots are stored, the PDF is generated and archived, and the activity is logged.

**W2. Cost estimate to quotation.**

1. Create the estimate, adding items from templates (norms are copied in) or by hand. Prices come from the catalogue or a supplier, or are entered manually.
2. The server recalculates on every edit. Add overhead, risk and profit in order. Finalize; the revision is locked.
3. "Generate quotation", choosing the level of detail: one line per top-level section, one per work item, or a lump sum. Overhead and profit are spread over the lines in proportion to direct cost, and any rounding remainder goes on the last line, so the quotation's net total equals the estimate's net price.
4. Lines keep `source_ce_*` links. Later edits to the quotation **do not** flow back to the estimate; the UI shows the difference.

**W3. Revision.** Editing a sent quotation copies revision *n* to *n+1* as a draft, and *n* becomes `superseded`. Accepted terms are never changed. Duplicating creates a new quotation from the latest revision.

**W4. Acceptance and project setup** (one transaction, in the `project-setup` orchestrator):

1. The revision becomes `accepted`, and `quotations.accepted_revision_id` is set.
2. The quotation is linked to an existing project, or a new one is created from the customer and title.
3. The project status moves to the "contracted" category.
4. **A baseline budget is created**: from the source estimate revision, by category, with estimate sections mapped to project phases (auto-created from top-level sections or mapped by the user); otherwise from quotation line categories; otherwise entered by hand.
5. If the estimate exists, **planned material requirements** are generated from `ce_item_materials`, grouped by material and phase.

**W5. Materials:**

- **Supplier delivery to a warehouse** → expense line with `allocation=warehouse` → `receipt` movement → stock and average cost updated, new `material_prices` row.
- **Reserve for a project:** requirements turn into reservations, checked against what is available (`on_hand − reserved`).
- **Issue to a project:** an `issue_to_project` movement plus a cost entry (category material, quantity, cost at average), and the reservation is marked fulfilled.
- **Return:** a `return_from_project` movement plus a negative cost entry.
- **Direct site purchase:** an expense line with `allocation=project` → a cost entry only.
- **Transfer:** two movements sharing a `transfer_group_id`.
- **Correction or waste:** an adjustment movement with a reason code, which needs `inventory.adjust`.

**W6. Work report:** filled in on site (possibly offline, with `client_ref`), then submitted. The manager approves:

1. The hours × the employee's cost rate on that date are snapshotted, and labor cost entries are posted.
2. Equipment use × the internal rate becomes equipment cost entries.
3. Only in `issue_on_approval` mode, material issue movements are created as well.
4. Undoing an approval posts reversal entries; nothing is deleted.

**W7. Expense entry:** a header plus lines, each allocated to a project, a warehouse or overhead. Posting creates the cost entries and movements described above. Voiding creates reversals.

**W8. Change orders** (*pótmunka*, very common in construction and missing from the spec): a new quotation with `kind=change_order` (or `reduction`) on the same project. When it is accepted, the contract value changes, and if an estimate supports it, a new budget version is created (the old one is kept as `superseded`).

**W9. Income:** advance, partial and final invoices are recorded (or later issued through Számlázz.hu or Billingo), and payments are matched to them. Outstanding amount = invoiced gross − received payments. "Not yet invoiced" = contract value − invoiced.

**W10. Profitability** (all net, all calculated on the server):

- *Original quotation value*: the accepted `original` revision's net total.
- *Current contract value*: the original plus accepted change orders, minus reductions.
- *Planned cost*: from the active budget, by category.
- *Actual cost*: the sum of `project_cost_entries`, by category.
- *Estimated profit*: contract value − planned cost.
- *Actual profit*: contract value − actual cost, labelled "to date" until the project is closed.
- *Forecast* (optional): actual cost + remaining planned cost.

**W11. Equipment:** assign, transfer (closes the current assignment and opens a new one), return (records condition), report damage, then a service record. Equipment that goes past its maintenance due date triggers a notification from a scheduled job.

**W12. Offline sync:** see risk 7 in section 9.

---

## 7. Authentication and authorization

### 7.1 Authentication

- **Passwords:** Argon2id. Minimum 12 characters, with optional zxcvbn-style strength checking.
- **Login protection:** after a few failed attempts, a growing delay and a temporary lock. `@nestjs/throttler` rate-limits the login, refresh and reset endpoints.
- **Access token:** a JWT valid for about 15 minutes, with `sub` and `sid`. Kept **in memory only** on the client, never in `localStorage`.
- **Refresh token:** 32 random bytes in a cookie that is `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`. Only its SHA-256 hash is stored in `user_sessions`.
  - It is **rotated on every refresh**. Reusing an already-rotated token revokes the whole token family, which detects theft.
  - A short grace window (about 10 seconds), together with Web Locks or BroadcastChannel coordination in the client, stops multiple open tabs from logging each other out.
- **On app start**, the client calls `POST /auth/refresh` to restore the session. The interceptor makes sure only one refresh runs at a time and holds other requests until it finishes.
- **CSRF:** the app is same-origin behind nginx with `SameSite=Strict`. The refresh endpoint additionally requires a custom header (`X-Requested-With`). All other endpoints use Bearer tokens, which CSRF cannot exploit.
- **Logout** revokes the current session. "Log out everywhere" revokes all of them. Deactivating a user or changing their password revokes all their sessions.
- **Password reset:** a single-use token valid for 30 minutes, sent by email. The response is the same whether or not the email exists.
- **Admin invite or reset link:** an important fallback, since many installations may have no email (SMTP) set up.

### 7.2 Authorization

- **Permission registry in code:** a typed constant in `packages/contracts`, synced to the `permissions` table. The frontend uses the same keys.
- **Deny by default:**
  - A global `JwtAuthGuard` plus a `PermissionsGuard`.
  - Every route must carry `@RequirePermissions(...)`, `@Public()` or `@AuthenticatedOnly()`.
  - An automated test lists all routes and fails if any lacks one of these.
- **Data scope** (`role_permissions.scope`): Workers see only *assigned* projects; owners, admins and accountants see *all*.
  - One central `ProjectAccessPolicy` provides `assertCanAccess(user, projectId, perm)` and `applyScope(queryBuilder, user, perm)`.
  - **Every** project-related query goes through it: lists, detail pages, documents, work reports, the dashboard, reports, search and calendar.
  - Each role gets authorization tests.
- **Field-level protection:** internal costs, margins, budgets and profit need `cost-estimation.view-internal` or `finance.read`. Response DTOs are built according to the caller's permissions, so a worker's project view never contains financial fields.
- **Effective permissions** are cached in memory per user and cleared when their roles change. That is safe because each installation runs a single API instance. Running several instances would need a version stamp in the token.
- **Safety rules:** the system Owner role can't be edited, and the last active Owner can't be deactivated.
- **Permissions to add to the spec's list:**
  - `quotations.send`, `cost-estimation.finalize`, `cost-estimation.view-internal`
  - `inventory.adjust`, `work-reports.create`, `work-reports.approve`
  - `tasks.*`, `calendar.*`, `documents.*`, `suppliers.*`, `employees.*`
  - `expenses.manage`, `payments.manage`, `reports.read`, `activity-log.read`, `roles.manage`

**Default role-to-permission summary:**

| Role | Scope | Highlights |
|---|---|---|
| Owner | all | everything |
| Admin | all | users, roles, settings, master data; finance read-only |
| Project Manager | all (or assigned) | projects, tasks, estimates (internal view), quotations, inventory issues, work report approval |
| Worker | assigned | read projects and tasks, create and submit own work reports, upload photos, no financial fields |
| Accountant | all | finance, quotations (approve and send), expenses, payments, reports |
| Viewer | all | `*.read` without internal or financial-detail permissions |

---

## 8. Recommended implementation order

Two changes to the spec's roadmap are proposed:

- **The material catalogue and norm library come before cost estimation**, because the spec's Phase 3 needs Phase 4 master data.
- **The cost ledger arrives together with inventory.**

| Phase | Content | Deliverable |
|---|---|---|
| **0. Scaffolding** | Workspace, lint, format, strict TypeScript, Docker Compose (PostgreSQL 18), migration pipeline, test setup (Vitest; integration tests against a real PostgreSQL 18), CI, ADRs, contracts package | Empty apps build, test and run |
| **1. Foundation** | Config, logging, error format, Swagger, auth (full section 7), users, roles, permissions, employees, company profile and branding, reference data (units, VAT rates, statuses), numbering, activity log, file storage core, Angular shell, theming, NgRx root, i18n setup, PWA manifest and service worker (assets only) | Log in, manage users and company, branded shell |
| **2. Core** | Customers, projects (statuses, phases, members, notes), basic tasks, dashboard skeleton, `ProjectAccessPolicy` | Usable CRM and project management |
| **3a. Quotations** | Revisions, line items, VAT and discounts in `pricing-engine`, send and lock, PDF, duplicate | Standalone quotations |
| **3b. Master data** | Suppliers, material categories and catalogue, price history, labor categories and rates, rate cards, norm library | Catalogue that estimates can use |
| **3c. Cost estimation** | Revisions, section and item tree, component lines, additions, recalculation, finalize, internal and external PDF, Excel | Professional estimates |
| **3d. Link-up** | Estimate → quotation, acceptance → project setup (budget baseline, requirements), change orders | Full commercial chain |
| **4. Inventory and equipment** | Warehouses, movements, stock, reservations, issue and return, **cost ledger**, equipment register, assignments, maintenance | Material and equipment tracking with project cost |
| **5. Operations and finance** | Work reports (+ labor and equipment posting), expenses, invoices and payments, profitability, full calendar, advanced tasks (kanban) | Operational and financial tracking |
| **6. Documents and reporting** | Document library UI, notifications (+ scheduled jobs), reports and exports, richer dashboard | Complete business features |
| **7. PWA and hardening** | Offline read cache, offline work-report and note drafts with sync, mobile polish, security review, end-to-end tests, backup and upgrade tooling | Production-ready |

Each phase follows the spec's Definition of Done, including tests that actually run.

---

## 9. Technical risks and architectural challenges

1. **Double counting actual costs.** Warehouse purchases, issues, work-report materials and equipment can each count the same cost twice. *Mitigation:* the single-ledger rules in section 4.0 plus the unique posting index.
2. **Historical immutability.** Quotations, estimates, company details on documents and VAT rates must not change after the fact. *Mitigation:* the revision model, snapshots, a locking trigger, `calc_engine_version`, and archived PDFs with checksums.
3. **Decimal handling end to end.** The `pg` driver returns strings, then JSON, then Angular, and a single `Number()` or `+` breaks it. *Mitigation:* a `Decimal` transformer, decimals as strings in the API, a decimal-input component that works on strings, and a lint rule against arithmetic on money types.
4. **"Configurable formulas" and configurable statuses** can grow without limit. *Mitigation:* ordered additions instead of a formula language, and status categories.
5. **Row-level data leaks.** One list endpoint, report or document download that skips the scope filter exposes data. *Mitigation:* one policy service, route-metadata tests, and per-role authorization tests on every list endpoint.
6. **Concurrency.** Stock rows, number sequences, and two people editing the same estimate. *Mitigation:* `FOR UPDATE` with a fixed lock order, sequence row locks, and `version` checks returning 409 Conflict.
7. **Offline sync.** iOS PWAs have no Background Sync and their storage can be evicted, and conflicts can occur. Only drafts (work reports, notes) may be created offline. They use client UUIDs (`client_ref`) for idempotency, version checks, and an explicit "sync pending items" screen. Inventory and finance are never written offline.
8. **Hungarian tax rules.** Reverse-charge VAT in construction, VAT categories like AAM and TAM, and NAV Online Számla requires invoices to be reported to the tax authority. *Mitigation:* BuildFlow **does not issue legal invoices itself**; it only connects to providers such as Számlázz.hu and Billingo.
9. **Polymorphic links** (documents, notes, activity) lose foreign-key integrity. *Mitigation:* a `CHECK` on entity type, an authorization resolver for each entity type, and cleanup when the linked entity is deleted.
10. **Cost-estimate editor performance.** Hundreds or thousands of items and a server round-trip for every change. *Mitigation:* recalculate only the affected branch, return just the changed totals, use virtual scrolling, and debounce input. This is the strongest argument for the shared preview package (section 3).
11. **TypeORM pitfalls.** Passing transactions through service calls (which CLS handles), generated migrations that drop CHECK or EXCLUDE constraints, eager relations and N+1 queries. *Mitigation:* hand-written migrations, and plain query builder or SQL for reports.
12. **Running many separate installations.** Schema upgrades across N databases, backups of both the database and the file store, different SMTP setups. *Mitigation:* one image and one migration chain for everyone, no client-specific branches, a health and version endpoint, and scripted backup and restore.
13. **PDF generation.** Hungarian glyphs, image size and memory use. *Mitigation:* embedded fonts, a single shared browser instance, and a queue if needed.
14. **Gaps in the spec to confirm:** employees vs users, subcontractors (modelled as a supplier kind plus the `subcontract` cost category), change orders, inventory valuation method, and GDPR. Hungarian law requires financial records to be kept for 8 years, so customer and employee data must be **anonymised** rather than hard-deleted.
15. **Scope and NgRx boilerplate across 17 modules.** *Mitigation:* `createFeature` and `createActionGroup` conventions, a generic list-state helper, and keeping forms out of the store.
16. **Time zones.** Use `timestamptz` throughout, with business dates (work report day, document dates) as `date` in Europe/Budapest time, and test across daylight-saving changes.

---

## 10. Decisions needed before Phase 0

1. **Workspace:** a pnpm monorepo with a shared `contracts` package, without Nx.
2. **PostgreSQL 18** with `uuidv7()` keys.
3. **Revisions:** quotations and estimates both split into a logical record plus immutable revisions.
4. **Employees** kept separate from users.
5. **Single cost ledger** (`project_cost_entries`) with the double-counting rules in section 4.0. Work-report materials are information only by default.
6. **Weighted average** inventory valuation.
7. **Change orders** modelled as `quotations.kind`.
8. **Live estimate preview:** recalculation on the server only, or a shared calculation package so Angular can preview instantly.
9. **VAT rounding:** per line, or per VAT-rate group.
10. **PDF engine:** headless Chromium or `pdfmake`.
11. **i18n:** Angular's built-in `@angular/localize` (one build per language), or a runtime library such as Transloco (allows switching language without reloading, but adds a dependency).
12. **No legal invoicing** inside BuildFlow; invoicing only through provider integrations.
13. **Roadmap changes:** the master data and norm library before cost estimation, and the cost ledger together with inventory.
