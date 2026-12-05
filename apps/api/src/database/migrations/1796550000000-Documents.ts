import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 6a: the document library (docs/architecture.md 4.13).
 *
 * A document has versions (each a stored file) and links to the things it belongs to:
 * projects, customers, quotations, estimates, suppliers, equipment, work reports, tasks,
 * expenses and invoices. Deleting is soft; the files stay for the audit trail.
 */
export class Documents1796550000000 implements MigrationInterface {
  name = 'Documents1796550000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE document_categories (
        id                 uuid        PRIMARY KEY DEFAULT uuidv7(),
        name               text        NOT NULL,
        parent_id          uuid        REFERENCES document_categories (id),
        allowed_mime_types text[],
        sort_order         integer     NOT NULL DEFAULT 0,
        is_active          boolean     NOT NULL DEFAULT true,
        created_at         timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_document_categories_name CHECK (length(trim(name)) > 0)
      )
    `);
    await q.query(
      'CREATE UNIQUE INDEX uq_document_categories_name ON document_categories (lower(name))',
    );
    await q.query(`
      INSERT INTO document_categories (name, sort_order) VALUES
        ('Szerződések', 10), ('Tervek, rajzok', 20), ('Fotók', 30),
        ('Számlák, bizonylatok', 40), ('Engedélyek, nyilatkozatok', 50), ('Egyéb', 90)
    `);

    await q.query(`
      CREATE TABLE documents (
        id                  uuid        PRIMARY KEY DEFAULT uuidv7(),
        category_id         uuid        REFERENCES document_categories (id),
        title               text        NOT NULL,
        description         text,
        current_version_id  uuid,
        is_system_generated boolean     NOT NULL DEFAULT false,
        deleted_at          timestamptz,
        deleted_by          uuid        REFERENCES users (id),
        created_at          timestamptz NOT NULL DEFAULT now(),
        updated_at          timestamptz NOT NULL DEFAULT now(),
        created_by          uuid        REFERENCES users (id),
        updated_by          uuid        REFERENCES users (id),
        version             integer     NOT NULL DEFAULT 1,
        CONSTRAINT chk_documents_title CHECK (length(trim(title)) > 0)
      )
    `);
    await q.query(
      `CREATE TRIGGER trg_documents_updated_at BEFORE UPDATE ON documents FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
    );
    await q.query(`
      CREATE TABLE document_versions (
        id          uuid        PRIMARY KEY DEFAULT uuidv7(),
        document_id uuid        NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
        version_no  integer     NOT NULL,
        file_id     uuid        NOT NULL REFERENCES file_objects (id),
        comment     text,
        uploaded_by uuid        REFERENCES users (id),
        uploaded_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_document_versions_no UNIQUE (document_id, version_no),
        CONSTRAINT chk_document_versions_no CHECK (version_no > 0)
      )
    `);
    await q.query(`
      ALTER TABLE documents ADD CONSTRAINT fk_documents_current_version
        FOREIGN KEY (current_version_id) REFERENCES document_versions (id) DEFERRABLE INITIALLY DEFERRED
    `);
    await q.query(`
      CREATE TABLE document_links (
        document_id uuid        NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
        entity_type text        NOT NULL,
        entity_id   uuid        NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid        REFERENCES users (id),
        PRIMARY KEY (document_id, entity_type, entity_id),
        CONSTRAINT chk_document_links_type CHECK (entity_type IN ('project', 'customer', 'quotation',
          'cost_estimate', 'supplier', 'equipment', 'work_report', 'task', 'expense', 'invoice'))
      )
    `);
    await q.query(
      'CREATE INDEX idx_document_links_entity ON document_links (entity_type, entity_id)',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS document_links');
    await q.query('ALTER TABLE documents DROP CONSTRAINT IF EXISTS fk_documents_current_version');
    await q.query('DROP TABLE IF EXISTS document_versions');
    await q.query('DROP TABLE IF EXISTS documents');
    await q.query('DROP TABLE IF EXISTS document_categories');
  }
}
