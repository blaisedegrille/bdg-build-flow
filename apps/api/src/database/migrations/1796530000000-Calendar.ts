import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 5d: calendar events (docs/architecture.md 4.11).
 *
 * Only events of their own live here: site visits, meetings, deadlines. Tasks, project and
 * phase dates, maintenance and equipment returns are read from their own tables by the
 * combined calendar query, so nothing is copied or kept in sync.
 *
 * An all-day event is stored from midnight (Budapest) of its first day to midnight of its
 * last day, so `ends_at` is the start of the last day, not the day after.
 */
export class Calendar1796530000000 implements MigrationInterface {
  name = 'Calendar1796530000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE calendar_events (
        id          uuid        PRIMARY KEY DEFAULT uuidv7(),
        type        text        NOT NULL DEFAULT 'other',
        title       text        NOT NULL,
        description text,
        starts_at   timestamptz NOT NULL,
        ends_at     timestamptz NOT NULL,
        all_day     boolean     NOT NULL DEFAULT false,
        location    text,
        project_id  uuid        REFERENCES projects (id) ON DELETE CASCADE,
        customer_id uuid        REFERENCES customers (id),
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        created_by  uuid        REFERENCES users (id),
        updated_by  uuid        REFERENCES users (id),
        version     integer     NOT NULL DEFAULT 1,
        CONSTRAINT chk_calendar_events_type CHECK (type IN ('site_visit', 'meeting', 'deadline', 'other')),
        CONSTRAINT chk_calendar_events_range CHECK (ends_at >= starts_at),
        CONSTRAINT chk_calendar_events_title CHECK (length(trim(title)) > 0)
      )
    `);
    await q.query('CREATE INDEX idx_calendar_events_range ON calendar_events (starts_at, ends_at)');
    await q.query(
      'CREATE INDEX idx_calendar_events_project ON calendar_events (project_id) WHERE project_id IS NOT NULL',
    );
    await q.query(
      `CREATE TRIGGER trg_calendar_events_updated_at BEFORE UPDATE ON calendar_events FOR EACH ROW EXECUTE FUNCTION set_updated_at()`,
    );
    await q.query(`
      CREATE TABLE calendar_event_attendees (
        event_id    uuid NOT NULL REFERENCES calendar_events (id) ON DELETE CASCADE,
        employee_id uuid NOT NULL REFERENCES employees (id),
        PRIMARY KEY (event_id, employee_id)
      )
    `);
    await q.query(
      'CREATE INDEX idx_calendar_event_attendees_employee ON calendar_event_attendees (employee_id, event_id)',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS calendar_event_attendees');
    await q.query('DROP TABLE IF EXISTS calendar_events');
  }
}
