import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 6b: in-app notifications (docs/architecture.md 4.13).
 *
 * - One row per recipient. Events write them in the transaction that caused them; the
 *   scheduled checks (due dates, maintenance, overdue invoices, low stock) are idempotent
 *   through `dedupe_key`, unique per recipient.
 * - `entity_type` / `entity_id` let the app open the related record.
 * - E-mail and push are a later step: they will read the same rows (a delivery table keyed
 *   by notification and channel), so nothing here is in-app specific except `read_at`.
 */
export class Notifications1796560000000 implements MigrationInterface {
  name = 'Notifications1796560000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE notifications (
        id                uuid        PRIMARY KEY DEFAULT uuidv7(),
        recipient_user_id uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        type              text        NOT NULL,
        title             text        NOT NULL,
        body              text,
        entity_type       text,
        entity_id         uuid,
        project_id        uuid        REFERENCES projects (id) ON DELETE CASCADE,
        actor_user_id     uuid        REFERENCES users (id) ON DELETE SET NULL,
        dedupe_key        text,
        created_at        timestamptz NOT NULL DEFAULT now(),
        read_at           timestamptz,
        CONSTRAINT chk_notifications_type CHECK (length(type) > 0),
        CONSTRAINT chk_notifications_title CHECK (length(trim(title)) > 0),
        CONSTRAINT chk_notifications_entity CHECK ((entity_type IS NULL) = (entity_id IS NULL))
      )
    `);
    await q.query(
      'CREATE INDEX idx_notifications_inbox ON notifications (recipient_user_id, read_at NULLS FIRST, created_at DESC)',
    );
    await q.query(
      'CREATE UNIQUE INDEX uq_notifications_dedupe ON notifications (recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL',
    );
    await q.query('CREATE INDEX idx_notifications_created ON notifications (created_at)');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS notifications');
  }
}
