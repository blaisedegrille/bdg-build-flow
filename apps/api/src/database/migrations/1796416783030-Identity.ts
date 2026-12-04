import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Identity and access (docs/architecture.md, sections 4.2 and 4.4):
 * employees (people who work and cost money) and users (people who sign in),
 * roles, permissions, sessions for refresh-token rotation, password links and
 * user preferences.
 *
 * Permissions and the system roles' grants are synced from code at startup
 * (PermissionSyncService); this migration only creates the system roles.
 */
export class Identity1796416783030 implements MigrationInterface {
  name = 'Identity1796416783030';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE employees (
        id              uuid        PRIMARY KEY DEFAULT uuidv7(),
        full_name       text        NOT NULL,
        trade           text,
        phone           text,
        email           citext,
        employment_type text        NOT NULL DEFAULT 'employee',
        is_active       boolean     NOT NULL DEFAULT true,
        hired_on        date,
        left_on         date,
        notes           text,
        created_at      timestamptz NOT NULL DEFAULT now(),
        updated_at      timestamptz NOT NULL DEFAULT now(),
        created_by      uuid,
        updated_by      uuid,
        version         integer     NOT NULL DEFAULT 1,
        CONSTRAINT chk_employees_full_name CHECK (length(btrim(full_name)) > 0),
        CONSTRAINT chk_employees_employment_type CHECK (employment_type IN ('employee', 'contractor')),
        CONSTRAINT chk_employees_dates CHECK (left_on IS NULL OR hired_on IS NULL OR left_on >= hired_on)
      )
    `);
    await q.query(`
      CREATE INDEX idx_employees_name_search ON employees
        USING gin (immutable_unaccent(lower(full_name)) gin_trgm_ops)
    `);

    await q.query(`
      CREATE TABLE employee_cost_rates (
        id          uuid          PRIMARY KEY DEFAULT uuidv7(),
        employee_id uuid          NOT NULL,
        hourly_cost numeric(15,4) NOT NULL,
        valid_from  date          NOT NULL,
        valid_to    date,
        created_at  timestamptz   NOT NULL DEFAULT now(),
        created_by  uuid,
        CONSTRAINT fk_employee_cost_rates_employee_id FOREIGN KEY (employee_id) REFERENCES employees (id),
        CONSTRAINT chk_employee_cost_rates_hourly_cost CHECK (hourly_cost >= 0),
        CONSTRAINT chk_employee_cost_rates_period CHECK (valid_to IS NULL OR valid_to > valid_from),
        CONSTRAINT ex_employee_cost_rates_overlap EXCLUDE USING gist (
          employee_id WITH =,
          daterange(valid_from, valid_to, '[)') WITH &&
        )
      )
    `);

    await q.query(`
      CREATE TABLE users (
        id                   uuid        PRIMARY KEY DEFAULT uuidv7(),
        email                citext      NOT NULL,
        password_hash        text,
        full_name            text        NOT NULL,
        employee_id          uuid,
        is_active            boolean     NOT NULL DEFAULT true,
        must_change_password boolean     NOT NULL DEFAULT false,
        failed_login_count   integer     NOT NULL DEFAULT 0,
        locked_until         timestamptz,
        last_login_at        timestamptz,
        password_changed_at  timestamptz,
        created_at           timestamptz NOT NULL DEFAULT now(),
        updated_at           timestamptz NOT NULL DEFAULT now(),
        created_by           uuid,
        updated_by           uuid,
        version              integer     NOT NULL DEFAULT 1,
        CONSTRAINT uq_users_email UNIQUE (email),
        CONSTRAINT uq_users_employee_id UNIQUE (employee_id),
        CONSTRAINT fk_users_employee_id FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE SET NULL,
        CONSTRAINT fk_users_created_by FOREIGN KEY (created_by) REFERENCES users (id),
        CONSTRAINT fk_users_updated_by FOREIGN KEY (updated_by) REFERENCES users (id),
        CONSTRAINT chk_users_full_name CHECK (length(btrim(full_name)) > 0),
        CONSTRAINT chk_users_email CHECK (email ~ '^[^@\\s]+@[^@\\s]+$'),
        CONSTRAINT chk_users_failed_login_count CHECK (failed_login_count >= 0)
      )
    `);

    for (const table of ['employees', 'employee_cost_rates']) {
      await q.query(
        `ALTER TABLE ${table} ADD CONSTRAINT fk_${table}_created_by FOREIGN KEY (created_by) REFERENCES users (id)`,
      );
    }
    await q.query(
      'ALTER TABLE employees ADD CONSTRAINT fk_employees_updated_by FOREIGN KEY (updated_by) REFERENCES users (id)',
    );

    await q.query(`
      CREATE TABLE roles (
        id          uuid        PRIMARY KEY DEFAULT uuidv7(),
        key         text        NOT NULL,
        name        text        NOT NULL,
        description text,
        is_system   boolean     NOT NULL DEFAULT false,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid,
        updated_by  uuid,
        version     integer     NOT NULL DEFAULT 1,
        CONSTRAINT uq_roles_key UNIQUE (key),
        CONSTRAINT chk_roles_key CHECK (key ~ '^[a-z][a-z0-9_]*$'),
        CONSTRAINT fk_roles_created_by FOREIGN KEY (created_by) REFERENCES users (id),
        CONSTRAINT fk_roles_updated_by FOREIGN KEY (updated_by) REFERENCES users (id)
      )
    `);

    await q.query(`
      CREATE TABLE permissions (
        id          uuid PRIMARY KEY DEFAULT uuidv7(),
        key         text NOT NULL,
        module      text NOT NULL,
        description text NOT NULL,
        CONSTRAINT uq_permissions_key UNIQUE (key)
      )
    `);

    await q.query(`
      CREATE TABLE role_permissions (
        role_id       uuid NOT NULL,
        permission_id uuid NOT NULL,
        scope         text NOT NULL DEFAULT 'all',
        CONSTRAINT pk_role_permissions PRIMARY KEY (role_id, permission_id),
        CONSTRAINT fk_role_permissions_role_id FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
        CONSTRAINT fk_role_permissions_permission_id FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE,
        CONSTRAINT chk_role_permissions_scope CHECK (scope IN ('own', 'assigned', 'all'))
      )
    `);
    await q.query(
      'CREATE INDEX idx_role_permissions_permission_id ON role_permissions (permission_id)',
    );

    await q.query(`
      CREATE TABLE user_roles (
        user_id    uuid        NOT NULL,
        role_id    uuid        NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid,
        CONSTRAINT pk_user_roles PRIMARY KEY (user_id, role_id),
        CONSTRAINT fk_user_roles_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT fk_user_roles_role_id FOREIGN KEY (role_id) REFERENCES roles (id),
        CONSTRAINT fk_user_roles_created_by FOREIGN KEY (created_by) REFERENCES users (id)
      )
    `);
    await q.query('CREATE INDEX idx_user_roles_role_id ON user_roles (role_id)');

    // One row per refresh token. A login starts a family; each refresh rotates to a new row
    // in the same family. Presenting an already-rotated token revokes the whole family.
    await q.query(`
      CREATE TABLE user_sessions (
        id                uuid        PRIMARY KEY DEFAULT uuidv7(),
        user_id           uuid        NOT NULL,
        family_id         uuid        NOT NULL,
        parent_id         uuid,
        token_hash        bytea       NOT NULL,
        created_at        timestamptz NOT NULL DEFAULT now(),
        last_used_at      timestamptz,
        expires_at        timestamptz NOT NULL,
        family_expires_at timestamptz NOT NULL,
        rotated_at        timestamptz,
        revoked_at        timestamptz,
        revoke_reason     text,
        ip                inet,
        user_agent        text,
        CONSTRAINT uq_user_sessions_token_hash UNIQUE (token_hash),
        CONSTRAINT fk_user_sessions_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT fk_user_sessions_parent_id FOREIGN KEY (parent_id) REFERENCES user_sessions (id) ON DELETE SET NULL,
        CONSTRAINT chk_user_sessions_revoke_reason CHECK (
          revoke_reason IS NULL OR revoke_reason IN
            ('logout', 'logout_all', 'reuse_detected', 'password_changed', 'deactivated', 'expired')
        ),
        CONSTRAINT chk_user_sessions_expiry CHECK (expires_at <= family_expires_at)
      )
    `);
    await q.query('CREATE INDEX idx_user_sessions_user_id ON user_sessions (user_id)');
    await q.query('CREATE INDEX idx_user_sessions_family_id ON user_sessions (family_id)');

    await q.query(`
      CREATE TABLE password_tokens (
        id         uuid        PRIMARY KEY DEFAULT uuidv7(),
        user_id    uuid        NOT NULL,
        token_hash bytea       NOT NULL,
        purpose    text        NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at    timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid,
        CONSTRAINT uq_password_tokens_token_hash UNIQUE (token_hash),
        CONSTRAINT fk_password_tokens_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT fk_password_tokens_created_by FOREIGN KEY (created_by) REFERENCES users (id),
        CONSTRAINT chk_password_tokens_purpose CHECK (purpose IN ('invite', 'reset'))
      )
    `);
    await q.query('CREATE INDEX idx_password_tokens_user_id ON password_tokens (user_id)');

    await q.query(`
      CREATE TABLE user_preferences (
        user_id     uuid        PRIMARY KEY,
        theme       text        NOT NULL DEFAULT 'system',
        language    text,
        ui_settings jsonb       NOT NULL DEFAULT '{}'::jsonb,
        updated_at  timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_user_preferences_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT chk_user_preferences_theme CHECK (theme IN ('light', 'dark', 'system'))
      )
    `);

    for (const table of ['employees', 'users', 'roles', 'user_preferences']) {
      await q.query(
        `CREATE TRIGGER trg_${table}_updated_at BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
      );
    }

    await q.query(`
      INSERT INTO roles (key, name, description, is_system) VALUES
        ('owner',           'Tulajdonos',     'Full system access', true),
        ('admin',           'Adminisztrátor', 'Company and user management', true),
        ('project_manager', 'Projektvezető',  'Project and task management', true),
        ('worker',          'Munkatárs',      'Assigned projects and tasks', true),
        ('accountant',      'Könyvelő',       'Financial and quotation management', true),
        ('viewer',          'Megtekintő',     'Read-only access', true)
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'user_preferences',
      'password_tokens',
      'user_sessions',
      'user_roles',
      'role_permissions',
      'permissions',
      'roles',
    ]) {
      await q.query(`DROP TABLE ${table}`);
    }
    await q.query(
      'ALTER TABLE employee_cost_rates DROP CONSTRAINT fk_employee_cost_rates_created_by',
    );
    await q.query('ALTER TABLE employees DROP CONSTRAINT fk_employees_created_by');
    await q.query('ALTER TABLE employees DROP CONSTRAINT fk_employees_updated_by');
    await q.query('DROP TABLE users');
    await q.query('DROP TABLE employee_cost_rates');
    await q.query('DROP TABLE employees');
  }
}
