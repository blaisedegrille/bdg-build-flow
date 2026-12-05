import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 7: notes written offline are sent later with a client-generated id, so a note sent
 * twice (a retry after a lost response) is stored once (docs/architecture.md, risk 7).
 */
export class NoteClientRef1796570000000 implements MigrationInterface {
  name = 'NoteClientRef1796570000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE notes ADD COLUMN client_ref uuid');
    await q.query('ALTER TABLE notes ADD CONSTRAINT uq_notes_client_ref UNIQUE (client_ref)');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE notes DROP COLUMN IF EXISTS client_ref');
  }
}
