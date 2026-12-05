import type { MigrationInterface, QueryRunner } from 'typeorm';

const AUDIT = `
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid REFERENCES users (id),
        updated_by  uuid REFERENCES users (id)`;

/**
 * Phase 2: customers and contacts, projects with phases, members and status history,
 * notes, basic tasks (docs/architecture.md 4.4, 4.5, 4.11).
 */
export class CustomersAndProjects1796431200000 implements MigrationInterface {
  name = 'CustomersAndProjects1796431200000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE customers (
        id                    uuid    PRIMARY KEY DEFAULT uuidv7(),
        type                  text    NOT NULL,
        name                  text    NOT NULL,
        tax_number            text,
        eu_vat_number         text,
        registration_number   text,
        email                 citext,
        phone                 text,
        billing_postal_code   text,
        billing_city          text,
        billing_street        text,
        billing_country       text    NOT NULL DEFAULT 'HU',
        notes                 text,
        is_active             boolean NOT NULL DEFAULT true,
        deleted_at            timestamptz,${AUDIT},
        version               integer NOT NULL DEFAULT 1,
        CONSTRAINT chk_customers_type CHECK (type IN ('individual', 'company')),
        CONSTRAINT chk_customers_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_customers_billing_country CHECK (billing_country ~ '^[A-Z]{2}$')
      )
    `);
    await q.query(
      'CREATE INDEX idx_customers_name_search ON customers USING gin (immutable_unaccent(lower(name)) gin_trgm_ops)',
    );
    // One live customer per tax number, compared by digits only (12345678-2-41 = 12345678241).
    await q.query(`
      CREATE UNIQUE INDEX uq_customers_tax_number ON customers ((regexp_replace(tax_number, '[^0-9A-Za-z]', '', 'g')))
       WHERE tax_number IS NOT NULL AND deleted_at IS NULL
    `);

    await q.query(`
      CREATE TABLE customer_contacts (
        id          uuid    PRIMARY KEY DEFAULT uuidv7(),
        customer_id uuid    NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
        name        text    NOT NULL,
        role        text,
        email       citext,
        phone       text,
        is_primary  boolean NOT NULL DEFAULT false,
        sort_order  integer NOT NULL DEFAULT 0,${AUDIT}
      )
    `);
    await q.query('CREATE INDEX idx_customer_contacts_customer ON customer_contacts (customer_id)');
    await q.query(
      'CREATE UNIQUE INDEX uq_customer_contacts_primary ON customer_contacts (customer_id) WHERE is_primary',
    );

    await q.query(`
      CREATE TABLE phase_templates (
        id          uuid    PRIMARY KEY DEFAULT uuidv7(),
        name        text    NOT NULL,
        description text,
        sort_order  integer NOT NULL DEFAULT 100,
        is_active   boolean NOT NULL DEFAULT true,${AUDIT},
        version     integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_phase_templates_name UNIQUE (name)
      )
    `);

    await q.query(`
      CREATE TABLE projects (
        id                   uuid    PRIMARY KEY DEFAULT uuidv7(),
        project_no           text    NOT NULL,
        name                 text    NOT NULL,
        description          text,
        customer_id          uuid    NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
        site_postal_code     text,
        site_city            text,
        site_street          text,
        site_contact_name    text,
        site_contact_phone   text,
        site_contact_email   citext,
        manager_employee_id  uuid    REFERENCES employees (id),
        status_id            uuid    NOT NULL REFERENCES project_statuses (id),
        priority             text    NOT NULL DEFAULT 'normal',
        planned_start        date,
        planned_end          date,
        actual_start         date,
        actual_end           date,
        currency             text    NOT NULL DEFAULT 'HUF',
        deleted_at           timestamptz,${AUDIT},
        version              integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_projects_project_no UNIQUE (project_no),
        CONSTRAINT chk_projects_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_projects_priority CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
        CONSTRAINT chk_projects_currency CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT chk_projects_planned CHECK (planned_end IS NULL OR planned_start IS NULL OR planned_end >= planned_start),
        CONSTRAINT chk_projects_actual CHECK (actual_end IS NULL OR actual_start IS NULL OR actual_end >= actual_start)
      )
    `);
    await q.query('CREATE INDEX idx_projects_customer ON projects (customer_id)');
    await q.query('CREATE INDEX idx_projects_status ON projects (status_id)');
    await q.query('CREATE INDEX idx_projects_manager ON projects (manager_employee_id)');
    await q.query(
      'CREATE INDEX idx_projects_name_search ON projects USING gin (immutable_unaccent(lower(name)) gin_trgm_ops)',
    );

    await q.query(`
      CREATE TABLE project_members (
        project_id    uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
        employee_id   uuid NOT NULL REFERENCES employees (id),
        project_role  text,
        assigned_from date,
        assigned_to   date,
        created_at    timestamptz NOT NULL DEFAULT now(),
        created_by    uuid REFERENCES users (id),
        PRIMARY KEY (project_id, employee_id),
        CONSTRAINT chk_project_members_period CHECK (assigned_to IS NULL OR assigned_from IS NULL OR assigned_to >= assigned_from)
      )
    `);
    // "Which projects is this employee on?" drives the assigned-scope filter on every list.
    await q.query(
      'CREATE INDEX idx_project_members_employee ON project_members (employee_id, project_id)',
    );

    await q.query(`
      CREATE TABLE project_status_history (
        id             uuid        PRIMARY KEY DEFAULT uuidv7(),
        project_id     uuid        NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
        from_status_id uuid        REFERENCES project_statuses (id),
        to_status_id   uuid        NOT NULL REFERENCES project_statuses (id),
        changed_by     uuid        REFERENCES users (id),
        changed_at     timestamptz NOT NULL DEFAULT now(),
        comment        text
      )
    `);
    await q.query(
      'CREATE INDEX idx_project_status_history_project ON project_status_history (project_id, changed_at DESC)',
    );

    await q.query(`
      CREATE TABLE project_phases (
        id                      uuid    PRIMARY KEY DEFAULT uuidv7(),
        project_id              uuid    NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
        name                    text    NOT NULL,
        description             text,
        sort_order              integer NOT NULL DEFAULT 0,
        responsible_employee_id uuid    REFERENCES employees (id),
        status                  text    NOT NULL DEFAULT 'not_started',
        planned_start           date,
        planned_end             date,
        actual_start            date,
        actual_end              date,
        phase_template_id       uuid    REFERENCES phase_templates (id) ON DELETE SET NULL,${AUDIT},
        version                 integer NOT NULL DEFAULT 1,
        CONSTRAINT uq_project_phases_id_project UNIQUE (id, project_id),
        CONSTRAINT chk_project_phases_name CHECK (length(trim(name)) > 0),
        CONSTRAINT chk_project_phases_status CHECK (status IN ('not_started', 'in_progress', 'on_hold', 'completed')),
        CONSTRAINT chk_project_phases_planned CHECK (planned_end IS NULL OR planned_start IS NULL OR planned_end >= planned_start),
        CONSTRAINT chk_project_phases_actual CHECK (actual_end IS NULL OR actual_start IS NULL OR actual_end >= actual_start)
      )
    `);
    await q.query(
      'CREATE INDEX idx_project_phases_project ON project_phases (project_id, sort_order)',
    );

    await q.query(`
      CREATE TABLE project_phase_members (
        phase_id    uuid NOT NULL REFERENCES project_phases (id) ON DELETE CASCADE,
        employee_id uuid NOT NULL REFERENCES employees (id),
        PRIMARY KEY (phase_id, employee_id)
      )
    `);

    await q.query(`
      CREATE TABLE notes (
        id          uuid    PRIMARY KEY DEFAULT uuidv7(),
        entity_type text    NOT NULL,
        entity_id   uuid    NOT NULL,
        body        text    NOT NULL,
        is_pinned   boolean NOT NULL DEFAULT false,${AUDIT},
        version     integer NOT NULL DEFAULT 1,
        CONSTRAINT chk_notes_entity_type CHECK (entity_type IN ('project', 'customer')),
        CONSTRAINT chk_notes_body CHECK (length(trim(body)) > 0)
      )
    `);
    await q.query(
      'CREATE INDEX idx_notes_entity ON notes (entity_type, entity_id, created_at DESC)',
    );

    await q.query(`
      CREATE TABLE tasks (
        id           uuid    PRIMARY KEY DEFAULT uuidv7(),
        project_id   uuid    REFERENCES projects (id) ON DELETE CASCADE,
        phase_id     uuid,
        title        text    NOT NULL,
        description  text,
        status       text    NOT NULL DEFAULT 'todo',
        priority     text    NOT NULL DEFAULT 'normal',
        start_date   date,
        due_date     date,
        completed_at timestamptz,
        board_rank   text    NOT NULL DEFAULT 'm',${AUDIT},
        version      integer NOT NULL DEFAULT 1,
        -- A task's phase always belongs to the task's project.
        CONSTRAINT fk_tasks_phase FOREIGN KEY (phase_id, project_id) REFERENCES project_phases (id, project_id) ON DELETE SET NULL (phase_id),
        CONSTRAINT chk_tasks_phase_needs_project CHECK (phase_id IS NULL OR project_id IS NOT NULL),
        CONSTRAINT chk_tasks_title CHECK (length(trim(title)) > 0),
        CONSTRAINT chk_tasks_status CHECK (status IN ('todo', 'in_progress', 'review', 'completed', 'cancelled')),
        CONSTRAINT chk_tasks_priority CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
        CONSTRAINT chk_tasks_dates CHECK (due_date IS NULL OR start_date IS NULL OR due_date >= start_date),
        CONSTRAINT chk_tasks_completed CHECK ((status = 'completed') = (completed_at IS NOT NULL))
      )
    `);
    await q.query('CREATE INDEX idx_tasks_project_status ON tasks (project_id, status)');
    await q.query(
      "CREATE INDEX idx_tasks_open_due ON tasks (due_date) WHERE status NOT IN ('completed', 'cancelled')",
    );

    await q.query(`
      CREATE TABLE task_assignees (
        task_id     uuid NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
        employee_id uuid NOT NULL REFERENCES employees (id),
        PRIMARY KEY (task_id, employee_id)
      )
    `);
    await q.query(
      'CREATE INDEX idx_task_assignees_employee ON task_assignees (employee_id, task_id)',
    );

    for (const table of [
      'customers',
      'customer_contacts',
      'phase_templates',
      'projects',
      'project_phases',
      'notes',
      'tasks',
    ]) {
      await q.query(
        `CREATE TRIGGER trg_${table}_updated_at BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
      );
    }

    await q.query(`
      INSERT INTO phase_templates (name, sort_order) VALUES
        ('Felmérés, előkészítés', 10),
        ('Bontás', 20),
        ('Földmunka, alapozás', 30),
        ('Falazás, szerkezetépítés', 40),
        ('Tetőszerkezet, tetőfedés', 50),
        ('Villanyszerelés', 60),
        ('Víz-, gáz-, fűtésszerelés', 70),
        ('Vakolás', 80),
        ('Esztrich, aljzat', 90),
        ('Burkolás', 100),
        ('Festés, mázolás', 110),
        ('Nyílászárók beépítése', 120),
        ('Szigetelés, homlokzat', 130),
        ('Befejező munkák, átadás', 140)
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'task_assignees',
      'tasks',
      'notes',
      'project_phase_members',
      'project_phases',
      'project_status_history',
      'project_members',
      'projects',
      'phase_templates',
      'customer_contacts',
      'customers',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${table}`);
    }
  }
}
