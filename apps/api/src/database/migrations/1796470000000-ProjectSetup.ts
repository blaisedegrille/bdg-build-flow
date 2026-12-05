import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 3d: the commercial chain (docs/architecture.md 4.0, W2, W4, W8).
 * - Quotation lines keep links to the estimate they were generated from.
 * - Project budgets: versioned planned cost by phase and category; one active version.
 *   Budget lines are written once and never edited: a change creates a new version.
 * - Planned material requirements generated from the estimate's material lines.
 */
export class ProjectSetup1796470000000 implements MigrationInterface {
  name = 'ProjectSetup1796470000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE quotation_revisions
        ADD CONSTRAINT fk_quotation_revisions_source_ce_revision
        FOREIGN KEY (source_ce_revision_id) REFERENCES cost_estimate_revisions (id)
    `);
    // Sources are finalized revisions, which can never be deleted; RESTRICT documents it.
    await q.query(`
      ALTER TABLE quotation_items
        ADD CONSTRAINT fk_quotation_items_source_ce_section
          FOREIGN KEY (source_ce_section_id) REFERENCES ce_sections (id),
        ADD CONSTRAINT fk_quotation_items_source_ce_item
          FOREIGN KEY (source_ce_item_id) REFERENCES ce_items (id)
    `);
    await q.query(
      'CREATE INDEX idx_quotation_revisions_source_ce ON quotation_revisions (source_ce_revision_id) WHERE source_ce_revision_id IS NOT NULL',
    );

    await q.query(`
      CREATE TABLE project_budgets (
        id                    uuid        PRIMARY KEY DEFAULT uuidv7(),
        project_id            uuid        NOT NULL REFERENCES projects (id),
        version_no            integer     NOT NULL,
        status                text        NOT NULL DEFAULT 'active',
        source_type           text        NOT NULL,
        source_ce_revision_id uuid        REFERENCES cost_estimate_revisions (id),
        source_quotation_revision_id uuid REFERENCES quotation_revisions (id),
        reason                text,
        created_at            timestamptz NOT NULL DEFAULT now(),
        created_by            uuid        REFERENCES users (id),
        CONSTRAINT uq_project_budgets_version UNIQUE (project_id, version_no),
        CONSTRAINT uq_project_budgets_id_project UNIQUE (id, project_id),
        CONSTRAINT chk_project_budgets_status CHECK (status IN ('active', 'superseded')),
        CONSTRAINT chk_project_budgets_source CHECK (source_type IN ('cost_estimate', 'quotation', 'manual'))
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX uq_project_budgets_active ON project_budgets (project_id) WHERE status = 'active'`,
    );

    await q.query(`
      CREATE TABLE project_budget_lines (
        id          uuid          PRIMARY KEY DEFAULT uuidv7(),
        budget_id   uuid          NOT NULL,
        project_id  uuid          NOT NULL,
        phase_id    uuid,
        category    text          NOT NULL,
        amount_net  NUMERIC(15,2) NOT NULL,
        CONSTRAINT fk_project_budget_lines_budget FOREIGN KEY (budget_id, project_id)
          REFERENCES project_budgets (id, project_id) ON DELETE CASCADE,
        CONSTRAINT fk_project_budget_lines_phase FOREIGN KEY (phase_id, project_id)
          REFERENCES project_phases (id, project_id),
        CONSTRAINT uq_project_budget_lines UNIQUE NULLS NOT DISTINCT (budget_id, phase_id, category),
        CONSTRAINT chk_project_budget_lines_category CHECK (category IN
          ('material', 'labor', 'equipment', 'subcontract', 'other', 'overhead'))
      )
    `);
    await q.query('CREATE INDEX idx_project_budget_lines_phase ON project_budget_lines (phase_id)');

    await q.query(`
      CREATE TABLE project_material_requirements (
        id                         uuid          PRIMARY KEY DEFAULT uuidv7(),
        project_id                 uuid          NOT NULL REFERENCES projects (id),
        phase_id                   uuid,
        budget_id                  uuid          REFERENCES project_budgets (id),
        material_id                uuid          REFERENCES materials (id),
        name                       text          NOT NULL,
        unit_code                  text          NOT NULL,
        planned_qty                NUMERIC(15,4) NOT NULL,
        planned_unit_cost          NUMERIC(15,4),
        planned_total              NUMERIC(15,2),
        source_type                text          NOT NULL,
        source_ce_item_material_id uuid          REFERENCES ce_item_materials (id),
        created_at                 timestamptz   NOT NULL DEFAULT now(),
        created_by                 uuid          REFERENCES users (id),
        CONSTRAINT fk_project_material_requirements_phase FOREIGN KEY (phase_id, project_id)
          REFERENCES project_phases (id, project_id),
        CONSTRAINT chk_project_material_requirements_source CHECK (source_type IN ('cost_estimate', 'manual')),
        CONSTRAINT chk_project_material_requirements_qty CHECK (planned_qty > 0)
      )
    `);
    await q.query(
      'CREATE INDEX idx_project_material_requirements_project ON project_material_requirements (project_id, material_id)',
    );
    await q.query(
      'CREATE INDEX idx_project_material_requirements_phase ON project_material_requirements (phase_id)',
    );

    // Budget lines are history: written with their budget, never changed afterwards.
    await q.query(`
      CREATE FUNCTION project_budget_lines_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'project_budget_lines is append-only; create a new budget version'
          USING ERRCODE = 'restrict_violation';
      END $$
    `);
    await q.query(`
      CREATE TRIGGER trg_project_budget_lines_immutable BEFORE UPDATE OR DELETE ON project_budget_lines
        FOR EACH ROW EXECUTE FUNCTION project_budget_lines_immutable()
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS project_material_requirements');
    await q.query('DROP TABLE IF EXISTS project_budget_lines');
    await q.query('DROP FUNCTION IF EXISTS project_budget_lines_immutable()');
    await q.query('DROP TABLE IF EXISTS project_budgets');
    await q.query('DROP INDEX IF EXISTS idx_quotation_revisions_source_ce');
    await q.query(`ALTER TABLE quotation_items
      DROP CONSTRAINT IF EXISTS fk_quotation_items_source_ce_section,
      DROP CONSTRAINT IF EXISTS fk_quotation_items_source_ce_item`);
    await q.query(
      'ALTER TABLE quotation_revisions DROP CONSTRAINT IF EXISTS fk_quotation_revisions_source_ce_revision',
    );
  }
}
