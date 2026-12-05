import type { MigrationInterface, QueryRunner } from 'typeorm';

const AUDIT = `
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid REFERENCES users (id),
        updated_by  uuid REFERENCES users (id)`;

/**
 * Phase 5b: expenses (docs/architecture.md 4.12, W7).
 *
 * - An expense is a supplier document (invoice or till receipt): a header and lines, each
 *   allocated to a project (a cost entry), a warehouse (a stock receipt) or overhead.
 * - Posting creates those entries; voiding reverses them. A posted expense is never edited.
 * - The same supplier document cannot be entered twice while not voided.
 * - `vendor_name` names a seller without a supplier record (a hardware store receipt).
 */
export class Expenses1796510000000 implements MigrationInterface {
  name = 'Expenses1796510000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE expenses (
        id              uuid          PRIMARY KEY DEFAULT uuidv7(),
        expense_no      text          NOT NULL,
        supplier_id     uuid          REFERENCES suppliers (id),
        vendor_name     text,
        document_number text,
        document_date   date          NOT NULL,
        fulfilment_date date,
        due_date        date,
        currency        char(3)       NOT NULL DEFAULT 'HUF',
        total_net       NUMERIC(15,2) NOT NULL DEFAULT 0,
        total_vat       NUMERIC(15,2) NOT NULL DEFAULT 0,
        total_gross     NUMERIC(15,2) NOT NULL DEFAULT 0,
        status          text          NOT NULL DEFAULT 'draft',
        payment_status  text          NOT NULL DEFAULT 'unpaid',
        notes           text,
        posted_at       timestamptz,
        posted_by       uuid          REFERENCES users (id),
        voided_at       timestamptz,
        voided_by       uuid          REFERENCES users (id),
        void_reason     text,${AUDIT},
        version         integer       NOT NULL DEFAULT 1,
        CONSTRAINT uq_expenses_no UNIQUE (expense_no),
        CONSTRAINT chk_expenses_status CHECK (status IN ('draft', 'posted', 'voided')),
        CONSTRAINT chk_expenses_payment_status CHECK (payment_status IN ('unpaid', 'partial', 'paid')),
        CONSTRAINT chk_expenses_currency CHECK (currency = 'HUF'),
        CONSTRAINT chk_expenses_posted CHECK (status = 'draft' OR posted_at IS NOT NULL),
        CONSTRAINT chk_expenses_voided CHECK ((status = 'voided') = (voided_at IS NOT NULL)),
        CONSTRAINT chk_expenses_due CHECK (due_date IS NULL OR due_date >= document_date)
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX uq_expenses_supplier_document ON expenses (supplier_id, lower(document_number))
        WHERE status <> 'voided' AND supplier_id IS NOT NULL AND document_number IS NOT NULL
    `);
    await q.query('CREATE INDEX idx_expenses_date ON expenses (document_date DESC)');
    await q.query('CREATE INDEX idx_expenses_supplier ON expenses (supplier_id)');
    await q.query(
      `CREATE INDEX idx_expenses_unpaid ON expenses (due_date) WHERE status = 'posted' AND payment_status <> 'paid'`,
    );

    await q.query(`
      CREATE TABLE expense_lines (
        id                    uuid          PRIMARY KEY DEFAULT uuidv7(),
        expense_id            uuid          NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
        sort_order            integer       NOT NULL DEFAULT 0,
        description           text          NOT NULL,
        material_id           uuid          REFERENCES materials (id),
        quantity              NUMERIC(15,4) NOT NULL,
        unit_code             text          NOT NULL,
        unit_price_net        NUMERIC(15,4) NOT NULL,
        vat_rate_id           uuid          NOT NULL REFERENCES vat_rates (id),
        vat_rate_code         text          NOT NULL,
        vat_rate_percent      NUMERIC(7,4)  NOT NULL,
        net                   NUMERIC(15,2) NOT NULL,
        vat                   NUMERIC(15,2) NOT NULL,
        gross                 NUMERIC(15,2) NOT NULL,
        allocation            text          NOT NULL,
        project_id            uuid          REFERENCES projects (id),
        phase_id              uuid,
        warehouse_id          uuid          REFERENCES warehouses (id),
        cost_category         text          NOT NULL DEFAULT 'material',
        inventory_movement_id uuid          REFERENCES inventory_movements (id),
        CONSTRAINT fk_expense_lines_phase FOREIGN KEY (phase_id, project_id)
          REFERENCES project_phases (id, project_id),
        CONSTRAINT chk_expense_lines_description CHECK (length(trim(description)) > 0),
        CONSTRAINT chk_expense_lines_quantity CHECK (quantity > 0),
        CONSTRAINT chk_expense_lines_price CHECK (unit_price_net >= 0),
        CONSTRAINT chk_expense_lines_amounts CHECK (net >= 0 AND vat >= 0 AND gross = net + vat),
        CONSTRAINT chk_expense_lines_category CHECK (cost_category IN
          ('material', 'labor', 'equipment', 'subcontract', 'other')),
        CONSTRAINT chk_expense_lines_allocation CHECK (
          (allocation = 'project' AND project_id IS NOT NULL AND warehouse_id IS NULL)
          OR (allocation = 'warehouse' AND warehouse_id IS NOT NULL AND project_id IS NULL
              AND material_id IS NOT NULL AND cost_category = 'material')
          OR (allocation = 'overhead' AND project_id IS NULL AND warehouse_id IS NULL))
      )
    `);
    await q.query(
      'CREATE INDEX idx_expense_lines_expense ON expense_lines (expense_id, sort_order)',
    );
    await q.query(
      'CREATE INDEX idx_expense_lines_project ON expense_lines (project_id) WHERE project_id IS NOT NULL',
    );
    await q.query(
      `CREATE TRIGGER trg_expenses_updated_at BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS expense_lines');
    await q.query('DROP TABLE IF EXISTS expenses');
  }
}
