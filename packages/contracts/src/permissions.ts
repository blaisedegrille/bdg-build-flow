/**
 * Permission registry: the single list of permission keys, shared by the API (guards,
 * database sync) and the web app (navigation, buttons). The backend always decides;
 * the frontend only hides what the user cannot do.
 */

/** How far a permission reaches: own records, projects the user is assigned to, or everything. */
export const PERMISSION_SCOPES = ['own', 'assigned', 'all'] as const;
export type PermissionScope = (typeof PERMISSION_SCOPES)[number];

export const SCOPE_RANK: Record<PermissionScope, number> = { own: 1, assigned: 2, all: 3 };

export const PERMISSIONS = {
  'projects.read': 'View projects',
  'projects.create': 'Create projects',
  'projects.update': 'Edit projects',
  'projects.delete': 'Delete projects',

  'customers.read': 'View customers',
  'customers.create': 'Create customers',
  'customers.update': 'Edit customers',
  'customers.delete': 'Delete customers',

  'suppliers.read': 'View suppliers',
  'suppliers.manage': 'Create and edit suppliers',

  'quotations.read': 'View quotations',
  'quotations.create': 'Create quotations',
  'quotations.update': 'Edit draft quotations',
  'quotations.delete': 'Delete unsent quotations',
  'quotations.send': 'Send quotations to customers',
  'quotations.approve': 'Record quotation acceptance or rejection',

  'cost-estimation.read': 'View cost estimates (customer-facing totals)',
  'cost-estimation.create': 'Create cost estimates',
  'cost-estimation.update': 'Edit draft cost estimates',
  'cost-estimation.finalize': 'Finalize cost estimates',
  'cost-estimation.view-internal': 'View internal costs, overhead and margins',
  'cost-estimation.manage-library': 'Manage the norm library, labor rates and equipment rate cards',

  'inventory.read': 'View materials and stock',
  'inventory.manage': 'Manage materials, warehouses and prices',
  'inventory.stock-movement': 'Record receipts, issues, returns and transfers',
  'inventory.adjust': 'Record stock corrections and waste',

  'equipment.read': 'View equipment',
  'equipment.manage': 'Manage equipment, assignments and maintenance',

  'tasks.read': 'View tasks',
  'tasks.manage': 'Create and edit tasks',

  'calendar.read': 'View the calendar',
  'calendar.manage': 'Create and edit calendar events',

  'work-reports.read': 'View work reports',
  'work-reports.create': 'Create and submit work reports',
  'work-reports.approve': 'Approve or reject work reports',

  'finance.read': 'View financial data, budgets and profitability',
  'finance.manage': 'Record expenses, invoices and payments',

  'documents.read': 'View and download documents',
  'documents.manage': 'Upload and manage documents',

  'reports.read': 'View reports',

  'employees.read': 'View employees',
  'employees.manage': 'Create and edit employees',

  'users.read': 'View users and roles',
  'users.manage': 'Create users, assign roles, deactivate accounts',
  'roles.manage': 'Create and edit custom roles',

  'settings.read': 'View company settings',
  'settings.manage': 'Change company settings and branding',

  'activity-log.read': 'View the activity log',
} as const satisfies Record<string, string>;

export type PermissionKey = keyof typeof PERMISSIONS;

export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

/** Module part of a key: 'cost-estimation.finalize' → 'cost-estimation'. */
export function permissionModule(key: PermissionKey): string {
  return key.slice(0, key.indexOf('.'));
}

/** Effective permissions of a user: key → widest scope granted by any of their roles. */
export type PermissionGrants = Partial<Record<PermissionKey, PermissionScope>>;

export const SYSTEM_ROLE_KEYS = [
  'owner',
  'admin',
  'project_manager',
  'worker',
  'accountant',
  'viewer',
] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

const all = (...keys: PermissionKey[]): PermissionGrants =>
  Object.fromEntries(keys.map((k) => [k, 'all'])) as PermissionGrants;
const assigned = (...keys: PermissionKey[]): PermissionGrants =>
  Object.fromEntries(keys.map((k) => [k, 'assigned'])) as PermissionGrants;
const readOnly = PERMISSION_KEYS.filter((k) => k.endsWith('.read'));

/**
 * Default grants of the system roles (spec section 5.2). System roles are reset to these
 * on every start; custom roles (a later phase) are edited freely.
 */
export const SYSTEM_ROLE_GRANTS: Record<SystemRoleKey, PermissionGrants> = {
  owner: all(...PERMISSION_KEYS),

  admin: all(
    ...readOnly,
    'customers.create',
    'customers.update',
    'suppliers.manage',
    'inventory.manage',
    'cost-estimation.manage-library',
    'equipment.manage',
    'employees.manage',
    'users.manage',
    'roles.manage',
    'settings.manage',
    'documents.manage',
  ),

  project_manager: {
    ...all(
      'projects.read',
      'projects.create',
      'projects.update',
      'customers.read',
      'customers.create',
      'customers.update',
      'suppliers.read',
      'quotations.read',
      'quotations.create',
      'quotations.update',
      'quotations.send',
      'cost-estimation.read',
      'cost-estimation.create',
      'cost-estimation.update',
      'cost-estimation.finalize',
      'cost-estimation.view-internal',
      'cost-estimation.manage-library',
      'inventory.read',
      'inventory.stock-movement',
      'equipment.read',
      'equipment.manage',
      'tasks.read',
      'tasks.manage',
      'calendar.read',
      'calendar.manage',
      'work-reports.read',
      'work-reports.create',
      'work-reports.approve',
      'finance.read',
      'documents.read',
      'documents.manage',
      'reports.read',
      'employees.read',
    ),
  },

  worker: {
    ...assigned(
      'projects.read',
      'tasks.read',
      'tasks.manage',
      'calendar.read',
      'documents.read',
      'documents.manage',
      'equipment.read',
    ),
    'work-reports.read': 'own',
    'work-reports.create': 'own',
    'inventory.read': 'all',
  },

  accountant: all(
    'projects.read',
    'customers.read',
    'customers.create',
    'customers.update',
    'suppliers.read',
    'suppliers.manage',
    'quotations.read',
    'quotations.create',
    'quotations.update',
    'quotations.send',
    'quotations.approve',
    'cost-estimation.read',
    'cost-estimation.view-internal',
    'inventory.read',
    'equipment.read',
    'work-reports.read',
    'finance.read',
    'finance.manage',
    'documents.read',
    'documents.manage',
    'reports.read',
    'employees.read',
    'settings.read',
  ),

  viewer: all(...readOnly.filter((k) => k !== 'activity-log.read' && k !== 'finance.read')),
};

/** Hungarian display names of the system roles, stored in the database on creation. */
export const SYSTEM_ROLE_NAMES: Record<SystemRoleKey, string> = {
  owner: 'Tulajdonos',
  admin: 'Adminisztrátor',
  project_manager: 'Projektvezető',
  worker: 'Munkatárs',
  accountant: 'Könyvelő',
  viewer: 'Megtekintő',
};

/** True when `grants` contain `key` with at least `minScope`. */
export function hasPermission(
  grants: PermissionGrants,
  key: PermissionKey,
  minScope: PermissionScope = 'own',
): boolean {
  const scope = grants[key];
  return scope !== undefined && SCOPE_RANK[scope] >= SCOPE_RANK[minScope];
}
