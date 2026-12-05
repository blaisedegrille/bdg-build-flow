import type { MigrationInterface, QueryRunner } from 'typeorm';

const AUDIT = `
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid REFERENCES users (id),
        updated_by  uuid REFERENCES users (id)`;

const MONEY = 'NUMERIC(15,2) NOT NULL DEFAULT 0';

/**
 * Phase 3c: cost estimates as a logical record plus revisions (docs/architecture.md 4.7).
 * A finalized revision is immutable, enforced by triggers on the revision and on every
 * child table. Catalogue figures are copied into the lines, never referenced live.
 */
export class CostEstimates1796460000000 implements MigrationInterface {
  name = 'CostEstimates1796460000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE cost_estimates (
        id                  uuid    PRIMARY KEY DEFAULT uuidv7(),
        estimate_no         text    NOT NULL,
        name                text    NOT NULL,
        customer_id         uuid    REFERENCES customers (id),
        project_id          uuid    REFERENCES projects (id),
        status              text    NOT NULL DEFAULT 'draft',
        current_revision_id uuid,
        deleted_at          timestamptz,${AUDIT},
        version             integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_cost_estimates_no UNIQUE (estimate_no),
        CONSTRAINT chk_cost_estimates_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_cost_estimates_status CHECK (status IN ('draft', 'finalized', 'superseded', 'archived'))
      )
    `);
    await q.query(
      'CREATE INDEX idx_cost_estimates_name_search ON cost_estimates USING gin (immutable_unaccent(lower(name)) gin_trgm_ops)',
    );
    await q.query('CREATE INDEX idx_cost_estimates_project ON cost_estimates (project_id)');
    await q.query('CREATE INDEX idx_cost_estimates_customer ON cost_estimates (customer_id)');

    await q.query(`
      CREATE TABLE cost_estimate_revisions (
        id                  uuid    PRIMARY KEY DEFAULT uuidv7(),
        cost_estimate_id    uuid    NOT NULL REFERENCES cost_estimates (id),
        revision_no         integer NOT NULL,
        status              text    NOT NULL DEFAULT 'draft',
        currency            char(3) NOT NULL DEFAULT 'HUF',
        vat_rate_id         uuid    REFERENCES vat_rates (id),
        vat_rate_percent    NUMERIC(7,4) NOT NULL DEFAULT 27,
        notes               text,
        material_cost       ${MONEY},
        labor_cost          ${MONEY},
        equipment_cost      ${MONEY},
        other_direct_cost   ${MONEY},
        direct_cost         ${MONEY},
        indirect_cost       ${MONEY},
        overhead_cost       ${MONEY},
        total_cost          ${MONEY},
        profit              ${MONEY},
        net_price           ${MONEY},
        vat_amount          ${MONEY},
        gross_price         ${MONEY},
        total_labor_hours   NUMERIC(15,4) NOT NULL DEFAULT 0,
        calc_engine_version text    NOT NULL,
        calculated_at       timestamptz NOT NULL DEFAULT now(),
        finalized_at        timestamptz,
        finalized_by        uuid    REFERENCES users (id),${AUDIT},
        version             integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_cost_estimate_revisions_no UNIQUE (cost_estimate_id, revision_no),
        CONSTRAINT uq_cost_estimate_revisions_id_estimate UNIQUE (id, cost_estimate_id),
        CONSTRAINT chk_cost_estimate_revisions_status CHECK (status IN ('draft', 'finalized', 'superseded', 'archived')),
        CONSTRAINT chk_cost_estimate_revisions_finalized CHECK (status = 'draft' OR finalized_at IS NOT NULL),
        CONSTRAINT chk_cost_estimate_revisions_vat CHECK (vat_rate_percent BETWEEN 0 AND 100)
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX uq_cost_estimate_revisions_draft ON cost_estimate_revisions (cost_estimate_id) WHERE status = 'draft'`,
    );
    await q.query(`
      ALTER TABLE cost_estimates ADD CONSTRAINT fk_cost_estimates_current_revision
        FOREIGN KEY (current_revision_id, id) REFERENCES cost_estimate_revisions (id, cost_estimate_id)
        DEFERRABLE INITIALLY DEFERRED
    `);

    await q.query(`
      CREATE TABLE ce_sections (
        id                uuid    PRIMARY KEY DEFAULT uuidv7(),
        revision_id       uuid    NOT NULL REFERENCES cost_estimate_revisions (id) ON DELETE CASCADE,
        parent_id         uuid    REFERENCES ce_sections (id) ON DELETE CASCADE,
        code              text,
        name              text    NOT NULL,
        work_category_id  uuid    REFERENCES work_categories (id) ON DELETE SET NULL,
        sort_order        integer NOT NULL DEFAULT 0,
        subtotal          ${MONEY},
        CONSTRAINT chk_ce_sections_name CHECK (length(trim(name)) > 0)
      )
    `);
    await q.query('CREATE INDEX idx_ce_sections_revision ON ce_sections (revision_id, sort_order)');

    await q.query(`
      CREATE TABLE ce_items (
        id                     uuid          PRIMARY KEY DEFAULT uuidv7(),
        revision_id            uuid          NOT NULL REFERENCES cost_estimate_revisions (id) ON DELETE CASCADE,
        section_id             uuid          NOT NULL REFERENCES ce_sections (id) ON DELETE CASCADE,
        code                   text,
        name                   text          NOT NULL,
        description            text,
        unit_id                uuid          REFERENCES units (id),
        unit_code              text          NOT NULL,
        quantity               NUMERIC(15,4) NOT NULL,
        pricing_mode           text          NOT NULL DEFAULT 'components',
        unit_labor_cost        NUMERIC(15,4) NOT NULL DEFAULT 0,
        unit_material_cost     NUMERIC(15,4) NOT NULL DEFAULT 0,
        unit_machine_cost      NUMERIC(15,4) NOT NULL DEFAULT 0,
        unit_additional_cost   NUMERIC(15,4) NOT NULL DEFAULT 0,
        total_labor_cost       ${MONEY},
        total_material_cost    ${MONEY},
        total_machine_cost     ${MONEY},
        total_additional_cost  ${MONEY},
        total_cost             ${MONEY},
        labor_hours            NUMERIC(15,4) NOT NULL DEFAULT 0,
        template_id            uuid          REFERENCES work_item_templates (id) ON DELETE SET NULL,
        notes                  text,
        sort_order             integer       NOT NULL DEFAULT 0,
        CONSTRAINT chk_ce_items_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_ce_items_quantity CHECK (quantity > 0),
        CONSTRAINT chk_ce_items_mode CHECK (pricing_mode IN ('components', 'manual')),
        CONSTRAINT chk_ce_items_costs CHECK (
          unit_labor_cost >= 0 AND unit_material_cost >= 0 AND unit_machine_cost >= 0
          AND unit_additional_cost >= 0 AND labor_hours >= 0)
      )
    `);
    await q.query('CREATE INDEX idx_ce_items_section ON ce_items (section_id, sort_order)');
    await q.query('CREATE INDEX idx_ce_items_revision ON ce_items (revision_id)');

    await q.query(`
      CREATE TABLE ce_item_materials (
        id                uuid          PRIMARY KEY DEFAULT uuidv7(),
        item_id           uuid          NOT NULL REFERENCES ce_items (id) ON DELETE CASCADE,
        material_id       uuid          REFERENCES materials (id) ON DELETE SET NULL,
        sku               text,
        name              text          NOT NULL,
        unit_code         text          NOT NULL,
        norm_qty          NUMERIC(12,6) NOT NULL,
        waste_pct         NUMERIC(7,4)  NOT NULL DEFAULT 0,
        required_qty      NUMERIC(15,4) NOT NULL,
        unit_price        NUMERIC(15,4) NOT NULL,
        price_source      text          NOT NULL,
        supplier_id       uuid          REFERENCES suppliers (id) ON DELETE SET NULL,
        price_captured_at timestamptz   NOT NULL DEFAULT now(),
        total_cost        ${MONEY},
        sort_order        integer       NOT NULL DEFAULT 0,
        CONSTRAINT chk_ce_item_materials_source CHECK (price_source IN ('catalog', 'supplier', 'manual')),
        CONSTRAINT chk_ce_item_materials_values CHECK (
          norm_qty > 0 AND waste_pct BETWEEN 0 AND 100 AND unit_price >= 0)
      )
    `);
    await q.query(`
      CREATE TABLE ce_item_labor (
        id                uuid          PRIMARY KEY DEFAULT uuidv7(),
        item_id           uuid          NOT NULL REFERENCES ce_items (id) ON DELETE CASCADE,
        labor_category_id uuid          REFERENCES labor_categories (id) ON DELETE SET NULL,
        name              text          NOT NULL,
        norm_hours        NUMERIC(12,6) NOT NULL,
        hourly_rate       NUMERIC(15,4) NOT NULL,
        total_hours       NUMERIC(15,4) NOT NULL,
        total_cost        ${MONEY},
        sort_order        integer       NOT NULL DEFAULT 0,
        CONSTRAINT chk_ce_item_labor_values CHECK (norm_hours > 0 AND hourly_rate >= 0)
      )
    `);
    await q.query(`
      CREATE TABLE ce_item_equipment (
        id            uuid          PRIMARY KEY DEFAULT uuidv7(),
        item_id       uuid          NOT NULL REFERENCES ce_items (id) ON DELETE CASCADE,
        rate_card_id  uuid          REFERENCES equipment_rate_cards (id) ON DELETE SET NULL,
        name          text          NOT NULL,
        rate_basis    text          NOT NULL,
        usage_mode    text          NOT NULL,
        usage_qty     NUMERIC(12,6) NOT NULL,
        usage_total   NUMERIC(15,4) NOT NULL,
        rate          NUMERIC(15,4) NOT NULL,
        total_cost    ${MONEY},
        sort_order    integer       NOT NULL DEFAULT 0,
        CONSTRAINT chk_ce_item_equipment_basis CHECK (rate_basis IN ('hour', 'day', 'unit')),
        CONSTRAINT chk_ce_item_equipment_mode CHECK (usage_mode IN ('per_unit', 'fixed')),
        CONSTRAINT chk_ce_item_equipment_values CHECK (usage_qty > 0 AND rate >= 0)
      )
    `);
    for (const table of ['ce_item_materials', 'ce_item_labor', 'ce_item_equipment']) {
      await q.query(`CREATE INDEX idx_${table}_item ON ${table} (item_id, sort_order)`);
    }

    await q.query(`
      CREATE TABLE ce_cost_additions (
        id                uuid          PRIMARY KEY DEFAULT uuidv7(),
        revision_id       uuid          NOT NULL REFERENCES cost_estimate_revisions (id) ON DELETE CASCADE,
        sort_order        integer       NOT NULL DEFAULT 0,
        kind              text          NOT NULL,
        cost_class        text          NOT NULL,
        label             text          NOT NULL,
        method            text          NOT NULL,
        base              text          NOT NULL DEFAULT 'direct',
        percent           NUMERIC(7,4),
        fixed_amount      NUMERIC(15,2),
        calculated_amount ${MONEY},
        CONSTRAINT chk_ce_cost_additions_kind CHECK (kind IN ('indirect', 'overhead', 'transport',
          'waste_management', 'logistics', 'administrative', 'risk', 'profit')),
        CONSTRAINT chk_ce_cost_additions_class CHECK (cost_class IN ('indirect', 'overhead', 'profit')),
        CONSTRAINT chk_ce_cost_additions_method CHECK (
          (method = 'percent' AND percent IS NOT NULL AND percent BETWEEN 0 AND 1000 AND fixed_amount IS NULL)
          OR (method = 'fixed' AND fixed_amount IS NOT NULL AND fixed_amount >= 0 AND percent IS NULL)),
        CONSTRAINT chk_ce_cost_additions_base CHECK (base IN ('direct', 'material', 'labor', 'equipment', 'running_total'))
      )
    `);
    await q.query(
      'CREATE INDEX idx_ce_cost_additions_revision ON ce_cost_additions (revision_id, sort_order)',
    );

    // A finalized revision is frozen: content columns may not change and children may not
    // be added, changed or removed. Moving it on to superseded/archived is still allowed.
    await q.query(`
      CREATE FUNCTION cost_estimate_revisions_locked_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          IF OLD.status <> 'draft' THEN
            RAISE EXCEPTION 'cost estimate revision % is finalized', OLD.id USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN OLD;
        END IF;
        IF OLD.status <> 'draft' AND (
             NEW.cost_estimate_id IS DISTINCT FROM OLD.cost_estimate_id
          OR NEW.revision_no IS DISTINCT FROM OLD.revision_no
          OR NEW.currency IS DISTINCT FROM OLD.currency
          OR NEW.vat_rate_id IS DISTINCT FROM OLD.vat_rate_id
          OR NEW.vat_rate_percent IS DISTINCT FROM OLD.vat_rate_percent
          OR NEW.notes IS DISTINCT FROM OLD.notes
          OR NEW.direct_cost IS DISTINCT FROM OLD.direct_cost
          OR NEW.total_cost IS DISTINCT FROM OLD.total_cost
          OR NEW.net_price IS DISTINCT FROM OLD.net_price
          OR NEW.gross_price IS DISTINCT FROM OLD.gross_price
          OR NEW.calc_engine_version IS DISTINCT FROM OLD.calc_engine_version
          OR NEW.finalized_at IS DISTINCT FROM OLD.finalized_at
          OR NEW.status = 'draft') THEN
          RAISE EXCEPTION 'cost estimate revision % is finalized', OLD.id USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `);
    await q.query(`
      CREATE TRIGGER trg_cost_estimate_revisions_locked BEFORE UPDATE OR DELETE ON cost_estimate_revisions
        FOR EACH ROW EXECUTE FUNCTION cost_estimate_revisions_locked_guard()
    `);
    await q.query(`
      CREATE FUNCTION ce_children_locked_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        rev uuid;
        st  text;
      BEGIN
        IF TG_TABLE_NAME IN ('ce_item_materials', 'ce_item_labor', 'ce_item_equipment') THEN
          SELECT i.revision_id INTO rev FROM ce_items i
           WHERE i.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.item_id ELSE NEW.item_id END;
        ELSE
          rev := CASE WHEN TG_OP = 'DELETE' THEN OLD.revision_id ELSE NEW.revision_id END;
        END IF;
        SELECT status INTO st FROM cost_estimate_revisions WHERE id = rev;
        -- st is NULL while a cascading delete of a draft revision removes its children.
        IF st IS NOT NULL AND st <> 'draft' THEN
          RAISE EXCEPTION 'cost estimate revision % is finalized', rev USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END $$
    `);
    for (const table of [
      'ce_sections',
      'ce_items',
      'ce_item_materials',
      'ce_item_labor',
      'ce_item_equipment',
      'ce_cost_additions',
    ]) {
      await q.query(`
        CREATE TRIGGER trg_${table}_locked BEFORE INSERT OR UPDATE OR DELETE ON ${table}
          FOR EACH ROW EXECUTE FUNCTION ce_children_locked_guard()
      `);
    }
    for (const table of ['cost_estimates', 'cost_estimate_revisions']) {
      await q.query(
        `CREATE TRIGGER trg_${table}_updated_at BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(
      'ALTER TABLE cost_estimates DROP CONSTRAINT IF EXISTS fk_cost_estimates_current_revision',
    );
    for (const table of [
      'ce_cost_additions',
      'ce_item_equipment',
      'ce_item_labor',
      'ce_item_materials',
      'ce_items',
      'ce_sections',
      'cost_estimate_revisions',
      'cost_estimates',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${table}`);
    }
    await q.query('DROP FUNCTION IF EXISTS ce_children_locked_guard()');
    await q.query('DROP FUNCTION IF EXISTS cost_estimate_revisions_locked_guard()');
  }
}
