import type { MigrationInterface, QueryRunner } from 'typeorm';

const AUDIT = `
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid REFERENCES users (id),
        updated_by  uuid REFERENCES users (id)`;

/**
 * Phase 3b master data: suppliers, the material catalogue with append-only price history,
 * labor categories and rates, equipment rate cards, work categories and the norm library
 * (docs/architecture.md 4.4, 4.7, 4.8).
 */
export class MasterData1796450000000 implements MigrationInterface {
  name = 'MasterData1796450000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE suppliers (
        id            uuid    PRIMARY KEY DEFAULT uuidv7(),
        name          text    NOT NULL,
        kind          text    NOT NULL DEFAULT 'supplier',
        tax_number    text,
        contact_name  text,
        email         citext,
        phone         text,
        website       text,
        postal_code   text,
        city          text,
        street        text,
        country       text    NOT NULL DEFAULT 'HU',
        notes         text,
        is_active     boolean NOT NULL DEFAULT true,
        deleted_at    timestamptz,${AUDIT},
        version       integer NOT NULL DEFAULT 1,
        CONSTRAINT chk_suppliers_kind CHECK (kind IN ('supplier', 'subcontractor', 'rental', 'service')),
        CONSTRAINT chk_suppliers_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_suppliers_country CHECK (country ~ '^[A-Z]{2}$')
      )
    `);
    await q.query(
      'CREATE INDEX idx_suppliers_name_search ON suppliers USING gin (immutable_unaccent(lower(name)) gin_trgm_ops)',
    );
    await q.query(`
      CREATE UNIQUE INDEX uq_suppliers_tax_number ON suppliers ((regexp_replace(tax_number, '[^0-9A-Za-z]', '', 'g')))
       WHERE tax_number IS NOT NULL AND deleted_at IS NULL
    `);

    await q.query(`
      CREATE TABLE material_categories (
        id          uuid    PRIMARY KEY DEFAULT uuidv7(),
        parent_id   uuid    REFERENCES material_categories (id),
        name        text    NOT NULL,
        sort_order  integer NOT NULL DEFAULT 100,${AUDIT},
        version     integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_material_categories_name UNIQUE NULLS NOT DISTINCT (parent_id, name),
        CONSTRAINT chk_material_categories_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_material_categories_parent CHECK (parent_id IS DISTINCT FROM id)
      )
    `);

    await q.query(`
      CREATE TABLE materials (
        id                     uuid    PRIMARY KEY DEFAULT uuidv7(),
        sku                    text    NOT NULL,
        name                   text    NOT NULL,
        description            text,
        category_id            uuid    REFERENCES material_categories (id),
        unit_id                uuid    NOT NULL REFERENCES units (id),
        is_stock_tracked       boolean NOT NULL DEFAULT true,
        default_supplier_id    uuid    REFERENCES suppliers (id),
        current_purchase_price NUMERIC(15,4),
        default_selling_price  NUMERIC(15,4),
        currency               char(3) NOT NULL DEFAULT 'HUF',
        min_stock_level        NUMERIC(15,4),
        notes                  text,
        is_active              boolean NOT NULL DEFAULT true,${AUDIT},
        version                integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_materials_sku UNIQUE (sku),
        CONSTRAINT chk_materials_sku CHECK (length(trim(sku)) > 0),
        CONSTRAINT chk_materials_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_materials_prices CHECK (
          coalesce(current_purchase_price, 0) >= 0 AND coalesce(default_selling_price, 0) >= 0
          AND coalesce(min_stock_level, 0) >= 0)
      )
    `);
    await q.query(
      'CREATE INDEX idx_materials_name_search ON materials USING gin (immutable_unaccent(lower(name)) gin_trgm_ops)',
    );
    await q.query('CREATE INDEX idx_materials_category ON materials (category_id)');

    await q.query(`
      CREATE TABLE supplier_materials (
        id              uuid    PRIMARY KEY DEFAULT uuidv7(),
        supplier_id     uuid    NOT NULL REFERENCES suppliers (id),
        material_id     uuid    NOT NULL REFERENCES materials (id) ON DELETE CASCADE,
        supplier_sku    text,
        pack_size       NUMERIC(15,4),
        lead_time_days  integer,
        is_preferred    boolean NOT NULL DEFAULT false,${AUDIT},
        CONSTRAINT uq_supplier_materials UNIQUE (supplier_id, material_id),
        CONSTRAINT chk_supplier_materials_values CHECK (
          coalesce(pack_size, 1) > 0 AND coalesce(lead_time_days, 0) >= 0)
      )
    `);
    await q.query(
      'CREATE INDEX idx_supplier_materials_material ON supplier_materials (material_id)',
    );
    await q.query(
      'CREATE UNIQUE INDEX uq_supplier_materials_preferred ON supplier_materials (material_id) WHERE is_preferred',
    );

    // Append-only price history. valid_from is never in the future, so the "current" price
    // cached on materials is simply the latest row and needs no scheduled job.
    await q.query(`
      CREATE TABLE material_prices (
        id            uuid        PRIMARY KEY DEFAULT uuidv7(),
        material_id   uuid        NOT NULL REFERENCES materials (id),
        supplier_id   uuid        REFERENCES suppliers (id),
        price_type    text        NOT NULL,
        unit_price    NUMERIC(15,4) NOT NULL,
        currency      char(3)     NOT NULL DEFAULT 'HUF',
        valid_from    timestamptz NOT NULL DEFAULT now(),
        source        text        NOT NULL DEFAULT 'manual',
        source_ref_id uuid,
        note          text,
        created_by    uuid        REFERENCES users (id),
        created_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_material_prices_type CHECK (price_type IN ('purchase', 'selling')),
        CONSTRAINT chk_material_prices_source CHECK (source IN ('manual', 'receipt', 'expense', 'import')),
        CONSTRAINT chk_material_prices_price CHECK (unit_price >= 0),
        CONSTRAINT chk_material_prices_selling CHECK (price_type = 'purchase' OR supplier_id IS NULL),
        CONSTRAINT chk_material_prices_not_future CHECK (valid_from <= created_at + interval '1 minute')
      )
    `);
    await q.query(
      'CREATE INDEX idx_material_prices_lookup ON material_prices (material_id, price_type, valid_from DESC, id DESC)',
    );
    await q.query(`
      CREATE FUNCTION material_prices_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'material_prices is append-only' USING ERRCODE = 'restrict_violation';
      END $$
    `);
    await q.query(`
      CREATE TRIGGER trg_material_prices_append_only BEFORE UPDATE OR DELETE ON material_prices
        FOR EACH ROW EXECUTE FUNCTION material_prices_append_only()
    `);

    await q.query(`
      CREATE TABLE labor_categories (
        id          uuid    PRIMARY KEY DEFAULT uuidv7(),
        code        text    NOT NULL,
        name        text    NOT NULL,
        description text,
        is_active   boolean NOT NULL DEFAULT true,${AUDIT},
        version     integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_labor_categories_code UNIQUE (code),
        CONSTRAINT chk_labor_categories_code CHECK (length(trim(code)) > 0),
        CONSTRAINT chk_labor_categories_name CHECK (length(trim(name)) > 0)
      )
    `);
    await q.query(`
      CREATE TABLE labor_rates (
        id                uuid          PRIMARY KEY DEFAULT uuidv7(),
        labor_category_id uuid          NOT NULL REFERENCES labor_categories (id) ON DELETE CASCADE,
        hourly_rate       NUMERIC(15,4) NOT NULL,
        currency          char(3)       NOT NULL DEFAULT 'HUF',
        valid_from        date          NOT NULL,
        note              text,
        created_by        uuid          REFERENCES users (id),
        created_at        timestamptz   NOT NULL DEFAULT now(),
        CONSTRAINT uq_labor_rates UNIQUE (labor_category_id, valid_from),
        CONSTRAINT chk_labor_rates_rate CHECK (hourly_rate >= 0)
      )
    `);

    await q.query(`
      CREATE TABLE equipment_rate_cards (
        id          uuid          PRIMARY KEY DEFAULT uuidv7(),
        code        text          NOT NULL,
        name        text          NOT NULL,
        rate_basis  text          NOT NULL,
        rate        NUMERIC(15,4) NOT NULL,
        currency    char(3)       NOT NULL DEFAULT 'HUF',
        valid_from  date          NOT NULL DEFAULT CURRENT_DATE,
        notes       text,
        is_active   boolean       NOT NULL DEFAULT true,${AUDIT},
        version     integer       NOT NULL DEFAULT 1,
        CONSTRAINT uq_equipment_rate_cards_code UNIQUE (code),
        CONSTRAINT chk_equipment_rate_cards_basis CHECK (rate_basis IN ('hour', 'day', 'unit')),
        CONSTRAINT chk_equipment_rate_cards_rate CHECK (rate >= 0),
        CONSTRAINT chk_equipment_rate_cards_name CHECK (length(trim(name)) > 0)
      )
    `);

    await q.query(`
      CREATE TABLE work_categories (
        id          uuid    PRIMARY KEY DEFAULT uuidv7(),
        parent_id   uuid    REFERENCES work_categories (id),
        code        text    NOT NULL,
        name        text    NOT NULL,
        sort_order  integer NOT NULL DEFAULT 100,
        is_active   boolean NOT NULL DEFAULT true,${AUDIT},
        version     integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_work_categories_code UNIQUE NULLS NOT DISTINCT (parent_id, code),
        CONSTRAINT chk_work_categories_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_work_categories_parent CHECK (parent_id IS DISTINCT FROM id)
      )
    `);

    await q.query(`
      CREATE TABLE work_item_templates (
        id                    uuid          PRIMARY KEY DEFAULT uuidv7(),
        code                  text          NOT NULL,
        name                  text          NOT NULL,
        description           text,
        work_category_id      uuid          REFERENCES work_categories (id),
        unit_id               uuid          NOT NULL REFERENCES units (id),
        additional_unit_cost  NUMERIC(15,4) NOT NULL DEFAULT 0,
        notes                 text,
        is_active             boolean       NOT NULL DEFAULT true,${AUDIT},
        version               integer       NOT NULL DEFAULT 1,
        CONSTRAINT uq_work_item_templates_code UNIQUE (code),
        CONSTRAINT chk_work_item_templates_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_work_item_templates_cost CHECK (additional_unit_cost >= 0)
      )
    `);
    await q.query(
      'CREATE INDEX idx_work_item_templates_name_search ON work_item_templates USING gin (immutable_unaccent(lower(name)) gin_trgm_ops)',
    );
    await q.query(`
      CREATE TABLE work_item_template_materials (
        id           uuid          PRIMARY KEY DEFAULT uuidv7(),
        template_id  uuid          NOT NULL REFERENCES work_item_templates (id) ON DELETE CASCADE,
        material_id  uuid          NOT NULL REFERENCES materials (id),
        norm_qty     NUMERIC(12,6) NOT NULL,
        waste_pct    NUMERIC(7,4)  NOT NULL DEFAULT 0,
        sort_order   integer       NOT NULL DEFAULT 0,
        CONSTRAINT uq_work_item_template_materials UNIQUE (template_id, material_id),
        CONSTRAINT chk_work_item_template_materials_qty CHECK (norm_qty > 0),
        CONSTRAINT chk_work_item_template_materials_waste CHECK (waste_pct BETWEEN 0 AND 100)
      )
    `);
    await q.query(`
      CREATE TABLE work_item_template_labor (
        id                uuid          PRIMARY KEY DEFAULT uuidv7(),
        template_id       uuid          NOT NULL REFERENCES work_item_templates (id) ON DELETE CASCADE,
        labor_category_id uuid          NOT NULL REFERENCES labor_categories (id),
        norm_hours        NUMERIC(12,6) NOT NULL,
        sort_order        integer       NOT NULL DEFAULT 0,
        CONSTRAINT uq_work_item_template_labor UNIQUE (template_id, labor_category_id),
        CONSTRAINT chk_work_item_template_labor_hours CHECK (norm_hours > 0)
      )
    `);
    await q.query(`
      CREATE TABLE work_item_template_equipment (
        id            uuid          PRIMARY KEY DEFAULT uuidv7(),
        template_id   uuid          NOT NULL REFERENCES work_item_templates (id) ON DELETE CASCADE,
        rate_card_id  uuid          NOT NULL REFERENCES equipment_rate_cards (id),
        usage_mode    text          NOT NULL DEFAULT 'per_unit',
        usage_norm    NUMERIC(12,6) NOT NULL,
        sort_order    integer       NOT NULL DEFAULT 0,
        CONSTRAINT uq_work_item_template_equipment UNIQUE (template_id, rate_card_id),
        CONSTRAINT chk_work_item_template_equipment_mode CHECK (usage_mode IN ('per_unit', 'fixed')),
        CONSTRAINT chk_work_item_template_equipment_norm CHECK (usage_norm > 0)
      )
    `);
    for (const table of [
      'work_item_template_materials',
      'work_item_template_labor',
      'work_item_template_equipment',
    ]) {
      await q.query(`CREATE INDEX idx_${table}_template ON ${table} (template_id)`);
    }

    for (const table of [
      'suppliers',
      'material_categories',
      'materials',
      'supplier_materials',
      'labor_categories',
      'equipment_rate_cards',
      'work_categories',
      'work_item_templates',
    ]) {
      await q.query(
        `CREATE TRIGGER trg_${table}_updated_at BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'work_item_template_equipment',
      'work_item_template_labor',
      'work_item_template_materials',
      'work_item_templates',
      'work_categories',
      'equipment_rate_cards',
      'labor_rates',
      'labor_categories',
      'material_prices',
      'supplier_materials',
      'materials',
      'material_categories',
      'suppliers',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${table}`);
    }
    await q.query('DROP FUNCTION IF EXISTS material_prices_append_only()');
  }
}
