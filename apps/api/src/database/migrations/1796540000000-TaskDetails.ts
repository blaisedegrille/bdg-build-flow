import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 5d: task checklists, comments and board order (docs/architecture.md 4.11).
 *
 * - `board_rank` is compared bytewise (`COLLATE "C"`): ranks are strings between which a
 *   new rank can always be generated, and a locale collation (Hungarian digraphs such as
 *   "cs" or "sz") would change their order.
 * - Comments are soft-deleted so a thread keeps its shape; only the author edits them.
 */
export class TaskDetails1796540000000 implements MigrationInterface {
  name = 'TaskDetails1796540000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE tasks ALTER COLUMN board_rank TYPE text COLLATE "C"`);
    await q.query('CREATE INDEX idx_tasks_board ON tasks (status, board_rank)');

    await q.query(`
      CREATE TABLE task_checklist_items (
        id         uuid        PRIMARY KEY DEFAULT uuidv7(),
        task_id    uuid        NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
        text       text        NOT NULL,
        is_done    boolean     NOT NULL DEFAULT false,
        done_by    uuid        REFERENCES users (id),
        done_at    timestamptz,
        sort_order integer     NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid        REFERENCES users (id),
        CONSTRAINT chk_task_checklist_items_text CHECK (length(trim(text)) > 0),
        CONSTRAINT chk_task_checklist_items_done CHECK (is_done = (done_at IS NOT NULL))
      )
    `);
    await q.query(
      'CREATE INDEX idx_task_checklist_items_task ON task_checklist_items (task_id, sort_order)',
    );

    await q.query(`
      CREATE TABLE task_comments (
        id             uuid        PRIMARY KEY DEFAULT uuidv7(),
        task_id        uuid        NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
        author_user_id uuid        REFERENCES users (id),
        body           text        NOT NULL,
        created_at     timestamptz NOT NULL DEFAULT now(),
        edited_at      timestamptz,
        deleted_at     timestamptz,
        deleted_by     uuid        REFERENCES users (id),
        CONSTRAINT chk_task_comments_body CHECK (length(trim(body)) > 0)
      )
    `);
    await q.query('CREATE INDEX idx_task_comments_task ON task_comments (task_id, created_at)');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS task_comments');
    await q.query('DROP TABLE IF EXISTS task_checklist_items');
    await q.query('DROP INDEX IF EXISTS idx_tasks_board');
    await q.query('ALTER TABLE tasks ALTER COLUMN board_rank TYPE text COLLATE "default"');
  }
}
