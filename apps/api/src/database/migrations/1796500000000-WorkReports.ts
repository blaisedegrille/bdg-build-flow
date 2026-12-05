import type { MigrationInterface, QueryRunner } from 'typeorm';

const AUDIT = `
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid REFERENCES users (id),
        updated_by  uuid REFERENCES users (id)`;

/**
 * Phase 5a: work reports (docs/architecture.md 4.11, W6).
 *
 * - A report belongs to a project (and optionally a phase) and a day; it holds labour
 *   entries, equipment use and, for information, the materials used.
 * - Approval snapshots each employee's hourly cost on the report date and posts labour and
 *   equipment cost; undoing an approval posts reversals. `posting_no` numbers the
 *   approvals, so a report approved again after an undo posts its lines afresh: the ledger's
 *   double-posting guard becomes unique per (source, posting number).
 * - `client_ref` makes offline submissions idempotent.
 */
export class WorkReports1796500000000 implements MigrationInterface {
  name = 'WorkReports1796500000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE work_reports (
        id               uuid        PRIMARY KEY DEFAULT uuidv7(),
        report_no        text        NOT NULL,
        project_id       uuid        NOT NULL REFERENCES projects (id),
        phase_id         uuid,
        report_date      date        NOT NULL,
        description      text,
        status           text        NOT NULL DEFAULT 'draft',
        client_ref       uuid,
        submitted_at     timestamptz,
        submitted_by     uuid        REFERENCES users (id),
        reviewed_at      timestamptz,
        reviewed_by      uuid        REFERENCES users (id),
        rejection_reason text,
        posting_no       integer     NOT NULL DEFAULT 0,
        costs_posted_at  timestamptz,${AUDIT},
        version          integer     NOT NULL DEFAULT 1,
        CONSTRAINT uq_work_reports_no UNIQUE (report_no),
        CONSTRAINT uq_work_reports_client_ref UNIQUE (client_ref),
        CONSTRAINT fk_work_reports_phase FOREIGN KEY (phase_id, project_id)
          REFERENCES project_phases (id, project_id),
        CONSTRAINT chk_work_reports_status CHECK (status IN ('draft', 'submitted', 'approved', 'rejected')),
        CONSTRAINT chk_work_reports_rejection CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL)
      )
    `);
    await q.query(
      'CREATE INDEX idx_work_reports_project ON work_reports (project_id, report_date DESC)',
    );
    await q.query(
      `CREATE INDEX idx_work_reports_pending ON work_reports (submitted_at) WHERE status = 'submitted'`,
    );
    await q.query(
      'CREATE INDEX idx_work_reports_author ON work_reports (created_by, report_date DESC)',
    );

    await q.query(`
      CREATE TABLE work_report_entries (
        id                   uuid          PRIMARY KEY DEFAULT uuidv7(),
        work_report_id       uuid          NOT NULL REFERENCES work_reports (id) ON DELETE CASCADE,
        employee_id          uuid          NOT NULL REFERENCES employees (id),
        start_time           time,
        end_time             time,
        break_minutes        integer       NOT NULL DEFAULT 0,
        hours                NUMERIC(6,2)  NOT NULL,
        description          text,
        hourly_cost_snapshot NUMERIC(15,4),
        labor_cost           NUMERIC(15,2),
        sort_order           integer       NOT NULL DEFAULT 0,
        CONSTRAINT chk_work_report_entries_hours CHECK (hours > 0 AND hours <= 24),
        CONSTRAINT chk_work_report_entries_break CHECK (break_minutes >= 0),
        CONSTRAINT chk_work_report_entries_times CHECK (
          (start_time IS NULL) = (end_time IS NULL) AND (end_time IS NULL OR end_time > start_time))
      )
    `);
    await q.query(
      'CREATE INDEX idx_work_report_entries_report ON work_report_entries (work_report_id, sort_order)',
    );
    await q.query(
      'CREATE INDEX idx_work_report_entries_employee ON work_report_entries (employee_id)',
    );

    await q.query(`
      CREATE TABLE work_report_materials (
        id             uuid          PRIMARY KEY DEFAULT uuidv7(),
        work_report_id uuid          NOT NULL REFERENCES work_reports (id) ON DELETE CASCADE,
        material_id    uuid          REFERENCES materials (id),
        description    text          NOT NULL,
        quantity       NUMERIC(15,4) NOT NULL,
        unit_code      text          NOT NULL,
        sort_order     integer       NOT NULL DEFAULT 0,
        CONSTRAINT chk_work_report_materials_quantity CHECK (quantity > 0),
        CONSTRAINT chk_work_report_materials_description CHECK (length(trim(description)) > 0)
      )
    `);
    await q.query(
      'CREATE INDEX idx_work_report_materials_report ON work_report_materials (work_report_id)',
    );

    await q.query(`
      CREATE TABLE work_report_equipment (
        id             uuid          PRIMARY KEY DEFAULT uuidv7(),
        work_report_id uuid          NOT NULL REFERENCES work_reports (id) ON DELETE CASCADE,
        equipment_id   uuid          NOT NULL REFERENCES equipment (id),
        usage_hours    NUMERIC(8,2)  NOT NULL,
        rate_snapshot  NUMERIC(15,4),
        cost           NUMERIC(15,2),
        sort_order     integer       NOT NULL DEFAULT 0,
        CONSTRAINT chk_work_report_equipment_hours CHECK (usage_hours > 0 AND usage_hours <= 24)
      )
    `);
    await q.query(
      'CREATE INDEX idx_work_report_equipment_report ON work_report_equipment (work_report_id)',
    );

    await q.query(
      `CREATE TRIGGER trg_work_reports_updated_at BEFORE UPDATE ON work_reports FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
    );

    // The ledger's double-posting guard, per posting number (see above).
    await q.query(
      'ALTER TABLE project_cost_entries ADD COLUMN posting_no integer NOT NULL DEFAULT 1',
    );
    await q.query('DROP INDEX uq_project_cost_entries_source');
    await q.query(`
      CREATE UNIQUE INDEX uq_project_cost_entries_source
        ON project_cost_entries (source_type, source_id, posting_no) WHERE reversal_of_id IS NULL
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP INDEX IF EXISTS uq_project_cost_entries_source');
    await q.query('ALTER TABLE project_cost_entries DROP COLUMN IF EXISTS posting_no');
    await q.query(`
      CREATE UNIQUE INDEX uq_project_cost_entries_source ON project_cost_entries (source_type, source_id)
        WHERE reversal_of_id IS NULL
    `);
    await q.query('DROP TABLE IF EXISTS work_report_equipment');
    await q.query('DROP TABLE IF EXISTS work_report_materials');
    await q.query('DROP TABLE IF EXISTS work_report_entries');
    await q.query('DROP TABLE IF EXISTS work_reports');
  }
}
