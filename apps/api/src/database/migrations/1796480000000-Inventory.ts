import type { MigrationInterface, QueryRunner } from 'typeorm';

const AUDIT = `
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid REFERENCES users (id),
        updated_by  uuid REFERENCES users (id)`;

/** Movement types that add stock (when not a reversal). */
const IN_TYPES = `'opening', 'receipt', 'return_from_project', 'transfer_in', 'adjustment_in'`;

/**
 * Phase 4a: warehouses, stock at weighted average cost, the movement ledger, reservations
 * and the project cost ledger (docs/architecture.md 4.0, 4.9, 4.12, W5).
 *
 * - `inventory_movements` and `project_cost_entries` are append-only (trigger); mistakes
 *   are corrected with reversal or adjustment rows.
 * - `inventory_stocks` is derived from the movements and written only by InventoryService,
 *   with the row locked; `stock_value` carries the exact running value, so the average
 *   cost is value ÷ quantity and an issue of the last unit takes the whole remaining value.
 * - A cost entry's `(source_type, source_id)` is unique among non-reversals, so the same
 *   source can never be posted twice (rule 4 of section 4.0).
 */
export class Inventory1796480000000 implements MigrationInterface {
  name = 'Inventory1796480000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE warehouses (
        id         uuid    PRIMARY KEY DEFAULT uuidv7(),
        code       text    NOT NULL,
        name       text    NOT NULL,
        address    text,
        is_default boolean NOT NULL DEFAULT false,
        is_active  boolean NOT NULL DEFAULT true,
        notes      text,${AUDIT},
        version    integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_warehouses_code UNIQUE (code),
        CONSTRAINT chk_warehouses_code CHECK (length(trim(code)) > 0),
        CONSTRAINT chk_warehouses_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_warehouses_default_active CHECK (NOT is_default OR is_active)
      )
    `);
    await q.query(
      'CREATE UNIQUE INDEX uq_warehouses_default ON warehouses ((true)) WHERE is_default',
    );

    await q.query(`
      CREATE TABLE inventory_stocks (
        material_id   uuid          NOT NULL REFERENCES materials (id),
        warehouse_id  uuid          NOT NULL REFERENCES warehouses (id),
        qty_on_hand   NUMERIC(15,4) NOT NULL DEFAULT 0,
        qty_reserved  NUMERIC(15,4) NOT NULL DEFAULT 0,
        avg_unit_cost NUMERIC(15,4) NOT NULL DEFAULT 0,
        stock_value   NUMERIC(15,2) NOT NULL DEFAULT 0,
        updated_at    timestamptz   NOT NULL DEFAULT now(),
        version       integer       NOT NULL DEFAULT 1,
        PRIMARY KEY (material_id, warehouse_id),
        CONSTRAINT chk_inventory_stocks_on_hand CHECK (qty_on_hand >= 0),
        CONSTRAINT chk_inventory_stocks_reserved CHECK (qty_reserved >= 0),
        CONSTRAINT chk_inventory_stocks_value CHECK (stock_value >= 0 AND (qty_on_hand > 0 OR stock_value = 0))
      )
    `);
    await q.query('CREATE INDEX idx_inventory_stocks_warehouse ON inventory_stocks (warehouse_id)');

    await q.query(`
      CREATE TABLE inventory_movements (
        id                uuid          PRIMARY KEY DEFAULT uuidv7(),
        movement_no       text          NOT NULL,
        movement_type     text          NOT NULL,
        material_id       uuid          NOT NULL REFERENCES materials (id),
        warehouse_id      uuid          NOT NULL REFERENCES warehouses (id),
        qty_delta         NUMERIC(15,4) NOT NULL,
        qty_after         NUMERIC(15,4) NOT NULL,
        unit_cost         NUMERIC(15,4) NOT NULL,
        total_cost        NUMERIC(15,2) NOT NULL,
        value_after       NUMERIC(15,2) NOT NULL,
        project_id        uuid          REFERENCES projects (id),
        phase_id          uuid,
        supplier_id       uuid          REFERENCES suppliers (id),
        reservation_id    uuid,
        transfer_group_id uuid,
        reversal_of_id    uuid          REFERENCES inventory_movements (id),
        reason_code       text,
        document_ref      text,
        notes             text,
        occurred_at       timestamptz   NOT NULL DEFAULT now(),
        created_at        timestamptz   NOT NULL DEFAULT now(),
        created_by        uuid          REFERENCES users (id),
        CONSTRAINT uq_inventory_movements_no UNIQUE (movement_no),
        CONSTRAINT uq_inventory_movements_reversal UNIQUE (reversal_of_id),
        CONSTRAINT fk_inventory_movements_phase FOREIGN KEY (phase_id, project_id)
          REFERENCES project_phases (id, project_id),
        CONSTRAINT chk_inventory_movements_type CHECK (movement_type IN
          ('opening', 'receipt', 'issue_to_project', 'return_from_project', 'transfer_out',
           'transfer_in', 'adjustment_in', 'adjustment_out', 'waste')),
        CONSTRAINT chk_inventory_movements_qty CHECK (qty_delta <> 0),
        -- In-types add stock and out-types remove it; a reversal does the opposite.
        CONSTRAINT chk_inventory_movements_sign CHECK (
          (movement_type IN (${IN_TYPES})) = ((qty_delta > 0) = (reversal_of_id IS NULL))),
        CONSTRAINT chk_inventory_movements_project CHECK (
          (movement_type IN ('issue_to_project', 'return_from_project')) = (project_id IS NOT NULL)),
        CONSTRAINT chk_inventory_movements_transfer CHECK (
          (movement_type IN ('transfer_in', 'transfer_out')) = (transfer_group_id IS NOT NULL)),
        CONSTRAINT chk_inventory_movements_reason CHECK (
          movement_type NOT IN ('adjustment_in', 'adjustment_out', 'waste') OR reason_code IS NOT NULL),
        CONSTRAINT chk_inventory_movements_costs CHECK (unit_cost >= 0 AND qty_after >= 0 AND value_after >= 0)
      )
    `);
    await q.query(
      'CREATE INDEX idx_inventory_movements_stock ON inventory_movements (material_id, warehouse_id, occurred_at)',
    );
    await q.query(
      'CREATE INDEX idx_inventory_movements_project ON inventory_movements (project_id, material_id) WHERE project_id IS NOT NULL',
    );
    await q.query(
      'CREATE INDEX idx_inventory_movements_occurred ON inventory_movements (occurred_at DESC)',
    );

    await q.query(`
      CREATE TABLE material_reservations (
        id             uuid          PRIMARY KEY DEFAULT uuidv7(),
        project_id     uuid          NOT NULL REFERENCES projects (id),
        phase_id       uuid,
        material_id    uuid          NOT NULL REFERENCES materials (id),
        warehouse_id   uuid          NOT NULL REFERENCES warehouses (id),
        qty_reserved   NUMERIC(15,4) NOT NULL,
        qty_fulfilled  NUMERIC(15,4) NOT NULL DEFAULT 0,
        status         text          NOT NULL DEFAULT 'active',
        requirement_id uuid          REFERENCES project_material_requirements (id),
        notes          text,${AUDIT},
        version        integer       NOT NULL DEFAULT 1,
        CONSTRAINT fk_material_reservations_phase FOREIGN KEY (phase_id, project_id)
          REFERENCES project_phases (id, project_id),
        CONSTRAINT chk_material_reservations_status CHECK (status IN ('active', 'fulfilled', 'released')),
        CONSTRAINT chk_material_reservations_qty CHECK (
          qty_reserved > 0 AND qty_fulfilled >= 0 AND qty_fulfilled <= qty_reserved)
      )
    `);
    await q.query(
      `CREATE INDEX idx_material_reservations_project ON material_reservations (project_id, status)`,
    );
    await q.query(
      `CREATE INDEX idx_material_reservations_stock ON material_reservations (material_id, warehouse_id) WHERE status = 'active'`,
    );
    await q.query(`
      ALTER TABLE inventory_movements
        ADD CONSTRAINT fk_inventory_movements_reservation
        FOREIGN KEY (reservation_id) REFERENCES material_reservations (id)
    `);

    await q.query(`
      CREATE TABLE project_cost_entries (
        id             uuid          PRIMARY KEY DEFAULT uuidv7(),
        project_id     uuid          NOT NULL REFERENCES projects (id),
        phase_id       uuid,
        cost_date      date          NOT NULL,
        category       text          NOT NULL,
        amount_net     NUMERIC(15,2) NOT NULL,
        material_id    uuid          REFERENCES materials (id),
        quantity       NUMERIC(15,4),
        unit_code      text,
        employee_id    uuid          REFERENCES employees (id),
        equipment_id   uuid,
        source_type    text          NOT NULL,
        source_id      uuid          NOT NULL,
        reversal_of_id uuid          REFERENCES project_cost_entries (id),
        description    text          NOT NULL,
        created_at     timestamptz   NOT NULL DEFAULT now(),
        created_by     uuid          REFERENCES users (id),
        CONSTRAINT uq_project_cost_entries_reversal UNIQUE (reversal_of_id),
        CONSTRAINT fk_project_cost_entries_phase FOREIGN KEY (phase_id, project_id)
          REFERENCES project_phases (id, project_id),
        CONSTRAINT chk_project_cost_entries_category CHECK (category IN
          ('material', 'labor', 'equipment', 'subcontract', 'other')),
        CONSTRAINT chk_project_cost_entries_source CHECK (source_type IN
          ('inventory_movement', 'work_report_entry', 'work_report_equipment', 'expense_line',
           'equipment_service', 'manual_adjustment')),
        CONSTRAINT chk_project_cost_entries_description CHECK (length(trim(description)) > 0)
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX uq_project_cost_entries_source ON project_cost_entries (source_type, source_id)
        WHERE reversal_of_id IS NULL
    `);
    await q.query(
      'CREATE INDEX idx_project_cost_entries_category ON project_cost_entries (project_id, category)',
    );
    await q.query(
      'CREATE INDEX idx_project_cost_entries_date ON project_cost_entries (project_id, cost_date)',
    );

    // Ledgers: no edits, no deletes.
    await q.query(`
      CREATE FUNCTION ledger_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION '% is append-only; record a reversal or an adjustment instead', TG_TABLE_NAME
          USING ERRCODE = 'restrict_violation';
      END $$
    `);
    for (const table of ['inventory_movements', 'project_cost_entries']) {
      await q.query(`
        CREATE TRIGGER trg_${table}_append_only BEFORE UPDATE OR DELETE ON ${table}
          FOR EACH ROW EXECUTE FUNCTION ledger_append_only()
      `);
    }
    for (const table of ['warehouses', 'material_reservations']) {
      await q.query(
        `CREATE TRIGGER trg_${table}_updated_at BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
      );
    }
    await q.query(
      `INSERT INTO warehouses (code, name, is_default) VALUES ('KOZPONTI', 'Központi raktár', true)`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS project_cost_entries');
    await q.query(
      'ALTER TABLE inventory_movements DROP CONSTRAINT IF EXISTS fk_inventory_movements_reservation',
    );
    await q.query('DROP TABLE IF EXISTS material_reservations');
    await q.query('DROP TABLE IF EXISTS inventory_movements');
    await q.query('DROP FUNCTION IF EXISTS ledger_append_only()');
    await q.query('DROP TABLE IF EXISTS inventory_stocks');
    await q.query('DROP TABLE IF EXISTS warehouses');
  }
}
