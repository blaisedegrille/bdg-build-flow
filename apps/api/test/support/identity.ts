import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  type AuthSession,
  type SystemRoleKey,
} from '@buildflow/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { PasswordHasher } from '../../src/common/security/password-hasher.js';
import { first } from './test-app.js';

export const TEST_PASSWORD = 'egy hosszú tesztjelszó';
const hasher = new PasswordHasher();

/**
 * Removes users, employees, sessions, files and log entries, keeping reference data
 * (roles, units, VAT rates, statuses, company profile). Not TRUNCATE … CASCADE: that would
 * also empty every table that references users.
 */
export async function resetIdentity(db: DataSource): Promise<void> {
  await db.query('UPDATE company_profile SET updated_by = NULL, logo_file_id = NULL');
  for (const table of [
    'units',
    'vat_rates',
    'project_statuses',
    'phase_templates',
    'roles',
    'employees',
  ]) {
    await db.query(`UPDATE ${table} SET created_by = NULL, updated_by = NULL`);
  }
  await db.query('UPDATE app_settings SET updated_by = NULL');
  await db.query(
    'TRUNCATE notifications, document_links, document_versions, documents, calendar_event_attendees, calendar_events, payments, invoices, expense_lines, expenses, work_report_equipment, work_report_materials, work_report_entries, work_reports, equipment_service_records, equipment_maintenance_plans, equipment_assignments, equipment, equipment_categories, project_cost_entries, material_reservations, inventory_movements, inventory_stocks, project_material_requirements, project_budget_lines, project_budgets, ce_cost_additions, ce_item_equipment, ce_item_labor, ce_item_materials, ce_items, ce_sections, cost_estimate_revisions, cost_estimates, ' +
      'work_item_template_equipment, work_item_template_labor, work_item_template_materials, work_item_templates, work_categories, ' +
      'equipment_rate_cards, labor_rates, labor_categories, material_prices, supplier_materials, materials, material_categories, suppliers, ' +
      'quotation_items, quotation_revisions, quotations, task_comments, task_checklist_items, task_assignees, tasks, notes, project_phase_members, project_phases, project_status_history, ' +
      'project_members, projects, customer_contacts, customers, activity_logs, number_sequences, user_sessions, password_tokens, user_roles, user_preferences, employee_cost_rates',
  );
  await db.query(`DELETE FROM warehouses WHERE code <> 'KOZPONTI'`);
  await db.query(
    `UPDATE warehouses SET is_default = true, is_active = true, created_by = NULL, updated_by = NULL WHERE code = 'KOZPONTI'`,
  );
  await db.query('DELETE FROM file_objects');
  await db.query('DELETE FROM users');
  await db.query('DELETE FROM employees');
}

export async function createUser(
  db: DataSource,
  options: { email: string; roles: SystemRoleKey[]; password?: string | null; fullName?: string },
): Promise<string> {
  const password = options.password === undefined ? TEST_PASSWORD : options.password;
  const { id } = first(
    await db.query<{ id: string }[]>(
      'INSERT INTO users (email, full_name, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [
        options.email,
        options.fullName ?? 'Teszt Felhasználó',
        password ? await hasher.hash(password) : null,
      ],
    ),
  );
  await db.query(
    'INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE key = ANY($2::text[])',
    [id, options.roles],
  );
  return id;
}

export interface SignedIn {
  session: AuthSession;
  token: string;
  /** Raw `bf_refresh=…` cookie pair. */
  cookie: string;
}

export function refreshCookieOf(res: request.Response): string {
  const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = setCookie.find((c) => c.startsWith('bf_refresh='));
  if (!cookie) throw new Error('No refresh cookie set');
  return cookie.split(';')[0]!;
}

export async function signIn(
  app: NestExpressApplication,
  email: string,
  password = TEST_PASSWORD,
): Promise<SignedIn> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password })
    .expect(200);
  const session = res.body.data as AuthSession;
  return { session, token: session.accessToken, cookie: refreshCookieOf(res) };
}

export const csrf = { [CSRF_HEADER]: CSRF_HEADER_VALUE };
