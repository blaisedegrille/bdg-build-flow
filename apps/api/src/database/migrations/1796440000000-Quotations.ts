import type { MigrationInterface, QueryRunner } from 'typeorm';

const AUDIT = `
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid REFERENCES users (id),
        updated_by  uuid REFERENCES users (id)`;

/**
 * Phase 3a: quotations as a logical record plus immutable revisions (docs/architecture.md 4.6).
 *
 * The archived PDF of a sent revision is referenced directly as a `file_objects` row (which
 * carries the SHA-256 checksum); the document library of Phase 6 will wrap it later.
 * `quotation_items.document_discount_amount` records each line's share of a document-level
 * discount, so per-line VAT (ADR 0001, decision 9) stays traceable.
 */
export class Quotations1796440000000 implements MigrationInterface {
  name = 'Quotations1796440000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE quotations (
        id                   uuid        PRIMARY KEY DEFAULT uuidv7(),
        quotation_no         text        NOT NULL,
        customer_id          uuid        NOT NULL REFERENCES customers (id),
        project_id           uuid        REFERENCES projects (id),
        kind                 text        NOT NULL DEFAULT 'original',
        title                text        NOT NULL,
        status               text        NOT NULL DEFAULT 'draft',
        current_revision_id  uuid,
        accepted_revision_id uuid,
        deleted_at           timestamptz,${AUDIT},
        version              integer     NOT NULL DEFAULT 1,
        CONSTRAINT uq_quotations_quotation_no UNIQUE (quotation_no),
        CONSTRAINT chk_quotations_kind CHECK (kind IN ('original', 'change_order', 'reduction')),
        CONSTRAINT chk_quotations_status CHECK (status IN ('draft', 'sent', 'viewed', 'accepted', 'rejected', 'expired', 'cancelled', 'superseded')),
        CONSTRAINT chk_quotations_change_order_project CHECK (kind = 'original' OR project_id IS NOT NULL)
      )
    `);
    await q.query(
      `CREATE INDEX ix_quotations_customer ON quotations (customer_id) WHERE deleted_at IS NULL`,
    );
    await q.query(
      `CREATE INDEX ix_quotations_project ON quotations (project_id) WHERE deleted_at IS NULL`,
    );
    await q.query(
      `CREATE INDEX ix_quotations_updated ON quotations (updated_at DESC) WHERE deleted_at IS NULL`,
    );
    await q.query(
      `CREATE INDEX ix_quotations_title_trgm ON quotations USING gin (title gin_trgm_ops)`,
    );

    await q.query(`
      CREATE TABLE quotation_revisions (
        id                uuid          PRIMARY KEY DEFAULT uuidv7(),
        quotation_id      uuid          NOT NULL REFERENCES quotations (id),
        revision_no       integer       NOT NULL,
        status            text          NOT NULL DEFAULT 'draft',
        title             text          NOT NULL,
        description       text,
        notes             text,
        payment_terms     text,
        issue_date        date          NOT NULL,
        valid_until       date          NOT NULL,
        currency          char(3)       NOT NULL DEFAULT 'HUF',
        discount_type     text          NOT NULL DEFAULT 'none',
        discount_value    numeric(15,4) NOT NULL DEFAULT 0,
        net_total         numeric(15,2) NOT NULL DEFAULT 0,
        discount_total    numeric(15,2) NOT NULL DEFAULT 0,
        vat_total         numeric(15,2) NOT NULL DEFAULT 0,
        gross_total       numeric(15,2) NOT NULL DEFAULT 0,
        customer_snapshot jsonb,
        company_snapshot  jsonb,
        source_ce_revision_id uuid,
        pdf_file_id       uuid          REFERENCES file_objects (id),
        calc_engine_version text        NOT NULL,
        sent_at           timestamptz,
        viewed_at         timestamptz,
        decided_at        timestamptz,
        decided_by        uuid          REFERENCES users (id),
        decision_note     text,
        public_token_hash bytea,
        locked_at         timestamptz,${AUDIT},
        version           integer       NOT NULL DEFAULT 1,
        CONSTRAINT uq_quotation_revisions_no UNIQUE (quotation_id, revision_no),
        CONSTRAINT uq_quotation_revisions_id_quotation UNIQUE (id, quotation_id),
        CONSTRAINT chk_quotation_revisions_status CHECK (status IN ('draft', 'sent', 'viewed', 'accepted', 'rejected', 'expired', 'cancelled', 'superseded')),
        CONSTRAINT chk_quotation_revisions_discount_type CHECK (discount_type IN ('none', 'percent', 'amount')),
        CONSTRAINT chk_quotation_revisions_discount_value CHECK (
          discount_value >= 0 AND (discount_type <> 'percent' OR discount_value <= 100)
          AND (discount_type <> 'none' OR discount_value = 0)),
        CONSTRAINT chk_quotation_revisions_valid_until CHECK (valid_until >= issue_date),
        CONSTRAINT chk_quotation_revisions_locked CHECK (status IN ('draft', 'cancelled') OR locked_at IS NOT NULL),
        CONSTRAINT chk_quotation_revisions_snapshots CHECK (
          locked_at IS NULL OR (customer_snapshot IS NOT NULL AND company_snapshot IS NOT NULL))
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX uq_quotation_revisions_accepted ON quotation_revisions (quotation_id) WHERE status = 'accepted'`,
    );
    await q.query(
      `CREATE UNIQUE INDEX uq_quotation_revisions_one_draft ON quotation_revisions (quotation_id) WHERE status = 'draft'`,
    );
    await q.query(`
      ALTER TABLE quotations
        ADD CONSTRAINT fk_quotations_current_revision FOREIGN KEY (current_revision_id, id)
          REFERENCES quotation_revisions (id, quotation_id) DEFERRABLE INITIALLY DEFERRED,
        ADD CONSTRAINT fk_quotations_accepted_revision FOREIGN KEY (accepted_revision_id, id)
          REFERENCES quotation_revisions (id, quotation_id) DEFERRABLE INITIALLY DEFERRED
    `);

    await q.query(`
      CREATE TABLE quotation_items (
        id                uuid          PRIMARY KEY DEFAULT uuidv7(),
        revision_id       uuid          NOT NULL REFERENCES quotation_revisions (id) ON DELETE CASCADE,
        sort_order        integer       NOT NULL,
        category          text,
        description       text          NOT NULL,
        quantity          numeric(15,4) NOT NULL,
        unit_id           uuid          REFERENCES units (id),
        unit_code         text          NOT NULL,
        unit_price        numeric(15,4) NOT NULL,
        discount_percent  numeric(7,4)  NOT NULL DEFAULT 0,
        vat_rate_id       uuid          REFERENCES vat_rates (id),
        vat_rate_code     text          NOT NULL,
        vat_rate_percent  numeric(7,4)  NOT NULL,
        net_amount        numeric(15,2) NOT NULL,
        document_discount_amount numeric(15,2) NOT NULL DEFAULT 0,
        vat_amount        numeric(15,2) NOT NULL,
        gross_amount      numeric(15,2) NOT NULL,
        source_ce_section_id uuid,
        source_ce_item_id    uuid,
        CONSTRAINT chk_quotation_items_category CHECK (category IS NULL OR category IN ('labor', 'material', 'service', 'other')),
        CONSTRAINT chk_quotation_items_quantity CHECK (quantity > 0),
        CONSTRAINT chk_quotation_items_unit_price CHECK (unit_price >= 0),
        CONSTRAINT chk_quotation_items_discount CHECK (discount_percent >= 0 AND discount_percent <= 100),
        CONSTRAINT chk_quotation_items_vat CHECK (vat_rate_percent >= 0 AND vat_rate_percent <= 100),
        CONSTRAINT chk_quotation_items_doc_discount CHECK (document_discount_amount >= 0 AND document_discount_amount <= net_amount)
      )
    `);
    await q.query(
      `CREATE INDEX ix_quotation_items_revision ON quotation_items (revision_id, sort_order)`,
    );

    // Defence in depth: a locked (sent) revision's content and items never change.
    await q.query(`
      CREATE FUNCTION quotation_items_locked_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        rev uuid := COALESCE(NEW.revision_id, OLD.revision_id);
      BEGIN
        IF EXISTS (SELECT 1 FROM quotation_revisions WHERE id = rev AND locked_at IS NOT NULL) THEN
          RAISE EXCEPTION 'quotation revision % is locked', rev USING ERRCODE = 'check_violation';
        END IF;
        IF TG_OP = 'UPDATE' AND NEW.revision_id <> OLD.revision_id
           AND EXISTS (SELECT 1 FROM quotation_revisions WHERE id = OLD.revision_id AND locked_at IS NOT NULL) THEN
          RAISE EXCEPTION 'quotation revision % is locked', OLD.revision_id USING ERRCODE = 'check_violation';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$
    `);
    await q.query(`
      CREATE TRIGGER trg_quotation_items_locked BEFORE INSERT OR UPDATE OR DELETE ON quotation_items
        FOR EACH ROW EXECUTE FUNCTION quotation_items_locked_guard()
    `);
    await q.query(`
      CREATE FUNCTION quotation_revisions_locked_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          IF OLD.locked_at IS NOT NULL THEN
            RAISE EXCEPTION 'quotation revision % is locked', OLD.id USING ERRCODE = 'check_violation';
          END IF;
          RETURN OLD;
        END IF;
        IF OLD.locked_at IS NOT NULL AND (
             NEW.locked_at IS DISTINCT FROM OLD.locked_at
          OR NEW.quotation_id <> OLD.quotation_id OR NEW.revision_no <> OLD.revision_no
          OR NEW.title <> OLD.title OR NEW.description IS DISTINCT FROM OLD.description
          OR NEW.notes IS DISTINCT FROM OLD.notes OR NEW.payment_terms IS DISTINCT FROM OLD.payment_terms
          OR NEW.issue_date <> OLD.issue_date OR NEW.valid_until <> OLD.valid_until
          OR NEW.currency <> OLD.currency OR NEW.discount_type <> OLD.discount_type
          OR NEW.discount_value <> OLD.discount_value OR NEW.net_total <> OLD.net_total
          OR NEW.discount_total <> OLD.discount_total OR NEW.vat_total <> OLD.vat_total
          OR NEW.gross_total <> OLD.gross_total
          OR NEW.customer_snapshot IS DISTINCT FROM OLD.customer_snapshot
          OR NEW.company_snapshot IS DISTINCT FROM OLD.company_snapshot
          OR NEW.pdf_file_id IS DISTINCT FROM OLD.pdf_file_id
          OR NEW.calc_engine_version <> OLD.calc_engine_version) THEN
          RAISE EXCEPTION 'quotation revision % is locked', OLD.id USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END $$
    `);
    await q.query(`
      CREATE TRIGGER trg_quotation_revisions_locked BEFORE UPDATE OR DELETE ON quotation_revisions
        FOR EACH ROW EXECUTE FUNCTION quotation_revisions_locked_guard()
    `);

    for (const table of ['quotations', 'quotation_revisions']) {
      await q.query(
        `CREATE TRIGGER trg_${table}_updated_at BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE quotation_items`);
    await q.query(
      `ALTER TABLE quotations DROP CONSTRAINT fk_quotations_current_revision, DROP CONSTRAINT fk_quotations_accepted_revision`,
    );
    await q.query(`DROP TABLE quotation_revisions`);
    await q.query(`DROP TABLE quotations`);
    await q.query(`DROP FUNCTION quotation_items_locked_guard()`);
    await q.query(`DROP FUNCTION quotation_revisions_locked_guard()`);
  }
}
