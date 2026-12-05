import type { MigrationInterface, QueryRunner } from 'typeorm';

const AUDIT = `
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid REFERENCES users (id),
        updated_by  uuid REFERENCES users (id)`;

/**
 * Phase 5c: outgoing invoices and payments (docs/architecture.md 4.12, W9).
 *
 * - BuildFlow does not issue legal invoices: an invoice issued elsewhere (or later through
 *   a provider) is recorded with its number, dates and amounts. One VAT rate per invoice;
 *   amounts are net, with VAT and gross computed by the server.
 * - Payments are matched to an invoice (incoming) or an expense (outgoing). They are
 *   append-only: a mistake is corrected with a reversal row. Each document keeps a
 *   payment status for filtering.
 * - Cancelling an invoice (after its payments are reversed) marks it cancelled; the
 *   cancelling document itself is issued in the invoicing program.
 */
export class InvoicesAndPayments1796520000000 implements MigrationInterface {
  name = 'InvoicesAndPayments1796520000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE invoices (
        id               uuid          PRIMARY KEY DEFAULT uuidv7(),
        invoice_number   text          NOT NULL,
        project_id       uuid          NOT NULL REFERENCES projects (id),
        customer_id      uuid          NOT NULL REFERENCES customers (id),
        kind             text          NOT NULL,
        description      text,
        issue_date       date          NOT NULL,
        fulfilment_date  date,
        due_date         date          NOT NULL,
        vat_rate_id      uuid          NOT NULL REFERENCES vat_rates (id),
        vat_rate_code    text          NOT NULL,
        vat_rate_percent NUMERIC(7,4)  NOT NULL,
        net              NUMERIC(15,2) NOT NULL,
        vat              NUMERIC(15,2) NOT NULL,
        gross            NUMERIC(15,2) NOT NULL,
        currency         char(3)       NOT NULL DEFAULT 'HUF',
        status           text          NOT NULL DEFAULT 'issued',
        payment_status   text          NOT NULL DEFAULT 'unpaid',
        provider         text          NOT NULL DEFAULT 'manual',
        external_id      text,
        external_url     text,
        cancelled_at     timestamptz,
        cancelled_by     uuid          REFERENCES users (id),
        cancel_reason    text,${AUDIT},
        version          integer       NOT NULL DEFAULT 1,
        CONSTRAINT chk_invoices_kind CHECK (kind IN ('advance', 'partial', 'final', 'other')),
        CONSTRAINT chk_invoices_status CHECK (status IN ('draft', 'issued', 'cancelled')),
        CONSTRAINT chk_invoices_payment_status CHECK (payment_status IN ('unpaid', 'partial', 'paid')),
        CONSTRAINT chk_invoices_provider CHECK (provider IN ('manual', 'szamlazz_hu', 'billingo')),
        CONSTRAINT chk_invoices_currency CHECK (currency = 'HUF'),
        CONSTRAINT chk_invoices_amounts CHECK (net >= 0 AND vat >= 0 AND gross = net + vat),
        CONSTRAINT chk_invoices_due CHECK (due_date >= issue_date),
        CONSTRAINT chk_invoices_cancelled CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
        CONSTRAINT chk_invoices_number CHECK (length(trim(invoice_number)) > 0)
      )
    `);
    await q.query('CREATE UNIQUE INDEX uq_invoices_number ON invoices (lower(invoice_number))');
    await q.query('CREATE INDEX idx_invoices_project ON invoices (project_id, issue_date)');
    await q.query('CREATE INDEX idx_invoices_customer ON invoices (customer_id)');
    await q.query(
      `CREATE INDEX idx_invoices_unpaid ON invoices (due_date) WHERE status = 'issued' AND payment_status <> 'paid'`,
    );
    await q.query(
      `CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
    );

    await q.query(`
      CREATE TABLE payments (
        id             uuid          PRIMARY KEY DEFAULT uuidv7(),
        direction      text          NOT NULL,
        invoice_id     uuid          REFERENCES invoices (id),
        expense_id     uuid          REFERENCES expenses (id),
        project_id     uuid          REFERENCES projects (id),
        customer_id    uuid          REFERENCES customers (id),
        supplier_id    uuid          REFERENCES suppliers (id),
        amount         NUMERIC(15,2) NOT NULL,
        currency       char(3)       NOT NULL DEFAULT 'HUF',
        paid_on        date          NOT NULL,
        method         text          NOT NULL,
        reference      text,
        notes          text,
        reversal_of_id uuid          REFERENCES payments (id),
        created_at     timestamptz   NOT NULL DEFAULT now(),
        created_by     uuid          REFERENCES users (id),
        CONSTRAINT uq_payments_reversal UNIQUE (reversal_of_id),
        CONSTRAINT chk_payments_direction CHECK (
          (direction = 'incoming' AND invoice_id IS NOT NULL AND expense_id IS NULL)
          OR (direction = 'outgoing' AND expense_id IS NOT NULL AND invoice_id IS NULL)),
        CONSTRAINT chk_payments_sign CHECK ((amount > 0) = (reversal_of_id IS NULL)),
        CONSTRAINT chk_payments_method CHECK (method IN ('transfer', 'cash', 'card', 'other')),
        CONSTRAINT chk_payments_currency CHECK (currency = 'HUF')
      )
    `);
    await q.query(
      'CREATE INDEX idx_payments_invoice ON payments (invoice_id) WHERE invoice_id IS NOT NULL',
    );
    await q.query(
      'CREATE INDEX idx_payments_expense ON payments (expense_id) WHERE expense_id IS NOT NULL',
    );
    await q.query('CREATE INDEX idx_payments_project ON payments (project_id, paid_on)');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS payments');
    await q.query('DROP TABLE IF EXISTS invoices');
  }
}
