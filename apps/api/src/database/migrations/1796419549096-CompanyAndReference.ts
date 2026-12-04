import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Company profile and branding, reference data (units, VAT rates, project statuses),
 * numbering, file storage metadata and the activity log (docs/architecture.md 4.3, 4.5, 4.13).
 */
export class CompanyAndReference1796419549096 implements MigrationInterface {
  name = 'CompanyAndReference1796419549096';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE file_objects (
        id             uuid        PRIMARY KEY DEFAULT uuidv7(),
        storage_key    text        NOT NULL,
        storage_driver text        NOT NULL DEFAULT 'local',
        original_name  text        NOT NULL,
        mime_type      text        NOT NULL,
        size_bytes     bigint      NOT NULL,
        sha256         bytea       NOT NULL,
        created_at     timestamptz NOT NULL DEFAULT now(),
        created_by     uuid,
        CONSTRAINT uq_file_objects_storage_key UNIQUE (storage_key),
        CONSTRAINT fk_file_objects_created_by FOREIGN KEY (created_by) REFERENCES users (id),
        CONSTRAINT chk_file_objects_size_bytes CHECK (size_bytes >= 0),
        CONSTRAINT chk_file_objects_sha256 CHECK (octet_length(sha256) = 32)
      )
    `);

    await q.query(`
      CREATE TABLE units (
        id             uuid        PRIMARY KEY DEFAULT uuidv7(),
        code           text        NOT NULL,
        name           text        NOT NULL,
        symbol         text        NOT NULL,
        dimension      text        NOT NULL,
        allows_decimal boolean     NOT NULL DEFAULT true,
        is_active      boolean     NOT NULL DEFAULT true,
        created_at     timestamptz NOT NULL DEFAULT now(),
        updated_at     timestamptz NOT NULL DEFAULT now(),
        created_by     uuid,
        updated_by     uuid,
        version        integer     NOT NULL DEFAULT 1,
        CONSTRAINT uq_units_code UNIQUE (code),
        CONSTRAINT fk_units_created_by FOREIGN KEY (created_by) REFERENCES users (id),
        CONSTRAINT fk_units_updated_by FOREIGN KEY (updated_by) REFERENCES users (id),
        CONSTRAINT chk_units_code CHECK (code ~ '^[a-z0-9_]{1,16}$'),
        CONSTRAINT chk_units_dimension CHECK (dimension IN ('count', 'length', 'area', 'volume', 'mass', 'time', 'lump_sum'))
      )
    `);

    await q.query(`
      CREATE TABLE vat_rates (
        id           uuid         PRIMARY KEY DEFAULT uuidv7(),
        code         text         NOT NULL,
        label        text         NOT NULL,
        rate_percent numeric(7,4) NOT NULL,
        kind         text         NOT NULL,
        valid_from   date,
        valid_to     date,
        is_active    boolean      NOT NULL DEFAULT true,
        created_at   timestamptz  NOT NULL DEFAULT now(),
        updated_at   timestamptz  NOT NULL DEFAULT now(),
        created_by   uuid,
        updated_by   uuid,
        version      integer      NOT NULL DEFAULT 1,
        CONSTRAINT uq_vat_rates_code UNIQUE (code),
        CONSTRAINT fk_vat_rates_created_by FOREIGN KEY (created_by) REFERENCES users (id),
        CONSTRAINT fk_vat_rates_updated_by FOREIGN KEY (updated_by) REFERENCES users (id),
        CONSTRAINT chk_vat_rates_kind CHECK (kind IN ('standard', 'reduced', 'zero', 'exempt', 'reverse_charge')),
        CONSTRAINT chk_vat_rates_rate CHECK (rate_percent >= 0 AND rate_percent <= 100),
        CONSTRAINT chk_vat_rates_zero_kinds CHECK (kind NOT IN ('zero', 'exempt', 'reverse_charge') OR rate_percent = 0),
        CONSTRAINT chk_vat_rates_period CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to > valid_from)
      )
    `);

    await q.query(`
      CREATE TABLE company_profile (
        id                      smallint    PRIMARY KEY DEFAULT 1,
        legal_name              text        NOT NULL,
        short_name              text,
        tax_number              text,
        eu_vat_number           text,
        registration_number     text,
        address_postal_code     text,
        address_city            text,
        address_street          text,
        address_country         char(2)     NOT NULL DEFAULT 'HU',
        phone                   text,
        email                   citext,
        website                 text,
        bank_account            text,
        logo_file_id            uuid,
        default_currency        char(3)     NOT NULL DEFAULT 'HUF',
        default_vat_rate_id     uuid,
        default_language        text        NOT NULL DEFAULT 'hu',
        default_quotation_terms text,
        default_payment_terms   text,
        payment_due_days        integer     NOT NULL DEFAULT 8,
        quotation_validity_days integer     NOT NULL DEFAULT 30,
        primary_color           text        NOT NULL DEFAULT '#005cbb',
        secondary_color         text,
        accent_color            text,
        default_theme           text        NOT NULL DEFAULT 'system',
        login_tagline           text,
        updated_at              timestamptz NOT NULL DEFAULT now(),
        updated_by              uuid,
        version                 integer     NOT NULL DEFAULT 1,
        CONSTRAINT chk_company_profile_single_row CHECK (id = 1),
        CONSTRAINT fk_company_profile_logo_file_id FOREIGN KEY (logo_file_id) REFERENCES file_objects (id),
        CONSTRAINT fk_company_profile_default_vat_rate_id FOREIGN KEY (default_vat_rate_id) REFERENCES vat_rates (id),
        CONSTRAINT fk_company_profile_updated_by FOREIGN KEY (updated_by) REFERENCES users (id),
        CONSTRAINT chk_company_profile_legal_name CHECK (length(btrim(legal_name)) > 0),
        CONSTRAINT chk_company_profile_currency CHECK (default_currency ~ '^[A-Z]{3}$'),
        CONSTRAINT chk_company_profile_country CHECK (address_country ~ '^[A-Z]{2}$'),
        CONSTRAINT chk_company_profile_days CHECK (payment_due_days BETWEEN 0 AND 365 AND quotation_validity_days BETWEEN 1 AND 365),
        CONSTRAINT chk_company_profile_colors CHECK (
          primary_color ~ '^#[0-9a-fA-F]{6}$'
          AND (secondary_color IS NULL OR secondary_color ~ '^#[0-9a-fA-F]{6}$')
          AND (accent_color IS NULL OR accent_color ~ '^#[0-9a-fA-F]{6}$')
        ),
        CONSTRAINT chk_company_profile_theme CHECK (default_theme IN ('light', 'dark', 'system'))
      )
    `);

    await q.query(`
      CREATE TABLE app_settings (
        key        text        PRIMARY KEY,
        value      jsonb       NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid,
        CONSTRAINT fk_app_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (id)
      )
    `);

    // One counter per document type and period (usually the year). Incremented atomically
    // with INSERT … ON CONFLICT DO UPDATE … RETURNING inside the caller's transaction.
    await q.query(`
      CREATE TABLE number_sequences (
        key        text    NOT NULL,
        period     text    NOT NULL,
        prefix     text    NOT NULL,
        next_value integer NOT NULL DEFAULT 1,
        padding    integer NOT NULL DEFAULT 4,
        CONSTRAINT pk_number_sequences PRIMARY KEY (key, period),
        CONSTRAINT chk_number_sequences_next_value CHECK (next_value >= 1),
        CONSTRAINT chk_number_sequences_padding CHECK (padding BETWEEN 1 AND 10)
      )
    `);

    await q.query(`
      CREATE TABLE project_statuses (
        id         uuid        PRIMARY KEY DEFAULT uuidv7(),
        key        text        NOT NULL,
        name       text        NOT NULL,
        category   text        NOT NULL,
        color      text        NOT NULL DEFAULT '#757575',
        sort_order integer     NOT NULL DEFAULT 0,
        is_system  boolean     NOT NULL DEFAULT false,
        is_active  boolean     NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid,
        updated_by uuid,
        version    integer     NOT NULL DEFAULT 1,
        CONSTRAINT uq_project_statuses_key UNIQUE (key),
        CONSTRAINT fk_project_statuses_created_by FOREIGN KEY (created_by) REFERENCES users (id),
        CONSTRAINT fk_project_statuses_updated_by FOREIGN KEY (updated_by) REFERENCES users (id),
        CONSTRAINT chk_project_statuses_key CHECK (key ~ '^[a-z][a-z0-9_]*$'),
        CONSTRAINT chk_project_statuses_category CHECK (
          category IN ('lead', 'pre_contract', 'contracted', 'active', 'on_hold', 'closed', 'cancelled')
        ),
        CONSTRAINT chk_project_statuses_color CHECK (color ~ '^#[0-9a-fA-F]{6}$')
      )
    `);

    await q.query(`
      CREATE TABLE activity_logs (
        id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        occurred_at   timestamptz NOT NULL DEFAULT now(),
        actor_user_id uuid,
        action        text        NOT NULL,
        entity_type   text        NOT NULL,
        entity_id     uuid,
        project_id    uuid,
        summary       text        NOT NULL,
        changes       jsonb,
        request_id    text,
        ip            inet,
        CONSTRAINT fk_activity_logs_actor_user_id FOREIGN KEY (actor_user_id) REFERENCES users (id),
        CONSTRAINT chk_activity_logs_action CHECK (action ~ '^[a-z][a-z0-9_-]*(\\.[a-z][a-z0-9_-]*)+$')
      )
    `);
    await q.query(
      'CREATE INDEX idx_activity_logs_entity ON activity_logs (entity_type, entity_id, occurred_at DESC)',
    );
    await q.query(
      'CREATE INDEX idx_activity_logs_project ON activity_logs (project_id, occurred_at DESC) WHERE project_id IS NOT NULL',
    );
    await q.query(
      'CREATE INDEX idx_activity_logs_actor ON activity_logs (actor_user_id, occurred_at DESC)',
    );
    await q.query(
      'CREATE INDEX idx_activity_logs_occurred_at ON activity_logs USING brin (occurred_at)',
    );

    // Append-only: whoever was granted write access by default privileges keeps INSERT and
    // SELECT only. Written generically because role names are installation-specific.
    await q.query(`
      DO $$
      DECLARE grantee_name text;
      BEGIN
        FOR grantee_name IN
          SELECT DISTINCT grantee FROM information_schema.role_table_grants
           WHERE table_schema = 'public' AND table_name = 'activity_logs'
             AND privilege_type IN ('UPDATE', 'DELETE', 'TRUNCATE') AND grantee <> current_user
        LOOP
          EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON activity_logs FROM %I', grantee_name);
        END LOOP;
      END
      $$
    `);

    for (const table of [
      'units',
      'vat_rates',
      'company_profile',
      'app_settings',
      'project_statuses',
    ]) {
      await q.query(
        `CREATE TRIGGER trg_${table}_updated_at BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
      );
    }

    await q.query(`
      INSERT INTO units (code, name, symbol, dimension, allows_decimal) VALUES
        ('db',  'darab',             'db',  'count',    false),
        ('m',   'méter',             'm',   'length',   true),
        ('fm',  'folyóméter',        'fm',  'length',   true),
        ('m2',  'négyzetméter',      'm²',  'area',     true),
        ('m3',  'köbméter',          'm³',  'volume',   true),
        ('l',   'liter',             'l',   'volume',   true),
        ('kg',  'kilogramm',         'kg',  'mass',     true),
        ('t',   'tonna',             't',   'mass',     true),
        ('zsak','zsák',              'zsák','count',    false),
        ('h',   'óra',               'óra', 'time',     true),
        ('nap', 'nap',               'nap', 'time',     true),
        ('klt', 'költség / átalány', 'klt', 'lump_sum', false)
    `);

    await q.query(`
      INSERT INTO vat_rates (code, label, rate_percent, kind) VALUES
        ('27',  '27%',                         27, 'standard'),
        ('18',  '18%',                         18, 'reduced'),
        ('5',   '5%',                          5,  'reduced'),
        ('0',   '0%',                          0,  'zero'),
        ('AAM', 'Alanyi adómentes (AAM)',      0,  'exempt'),
        ('TAM', 'Tárgyi adómentes (TAM)',      0,  'exempt'),
        ('FAD', 'Fordított adózás (FAD)',      0,  'reverse_charge')
    `);

    await q.query(`
      INSERT INTO company_profile (id, legal_name, default_vat_rate_id)
      SELECT 1, 'Saját cég', id FROM vat_rates WHERE code = '27'
    `);

    await q.query(`
      INSERT INTO project_statuses (key, name, category, color, sort_order, is_system) VALUES
        ('lead',          'Érdeklődés',          'lead',         '#78909c', 10, true),
        ('quoting',       'Ajánlatadás',         'pre_contract', '#5c6bc0', 20, true),
        ('contracted',    'Szerződött',          'contracted',   '#00897b', 30, true),
        ('in_progress',   'Folyamatban',         'active',       '#1e88e5', 40, true),
        ('on_hold',       'Szünetel',            'on_hold',      '#fb8c00', 50, true),
        ('completed',     'Befejezett',          'closed',       '#43a047', 60, true),
        ('cancelled',     'Elmaradt',            'cancelled',    '#8d6e63', 70, true)
    `);

    await q.query(`
      INSERT INTO app_settings (key, value) VALUES
        ('inventory.allow_negative_stock', 'false'),
        ('inventory.valuation', '"weighted_average"'),
        ('work_reports.material_consumption_mode', '"informational"')
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'activity_logs',
      'project_statuses',
      'number_sequences',
      'app_settings',
      'company_profile',
      'vat_rates',
      'units',
      'file_objects',
    ]) {
      await q.query(`DROP TABLE ${table}`);
    }
  }
}
