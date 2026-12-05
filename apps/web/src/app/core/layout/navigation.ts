import type { PermissionKey } from '@buildflow/contracts';
import type { IconName } from '../ui/icons';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** Shown only with this permission; omitted = every signed-in user. */
  permission?: PermissionKey;
}

export interface NavGroup {
  label: string | null;
  items: NavItem[];
}

/** Main menu. Add each feature here when its routes exist. */
export const NAVIGATION: NavGroup[] = [
  {
    label: null,
    items: [{ path: '/dashboard', label: $localize`Irányítópult`, icon: 'dashboard' }],
  },
  {
    label: $localize`Munka`,
    items: [
      {
        path: '/projects',
        label: $localize`Projektek`,
        icon: 'construction',
        permission: 'projects.read',
      },
      {
        path: '/quotations',
        label: $localize`Ajánlatok`,
        icon: 'request_quote',
        permission: 'quotations.read',
      },
      {
        path: '/estimates',
        label: $localize`Költségvetések`,
        icon: 'calculate',
        permission: 'cost-estimation.read',
      },
      { path: '/tasks', label: $localize`Feladatok`, icon: 'task_alt', permission: 'tasks.read' },
      {
        path: '/documents',
        label: $localize`Dokumentumok`,
        icon: 'folder',
        permission: 'documents.read',
      },
      {
        path: '/calendar',
        label: $localize`Naptár`,
        icon: 'calendar_month',
        permission: 'calendar.read',
      },
      {
        path: '/work-reports',
        label: $localize`Munkalapok`,
        icon: 'assignment',
        permission: 'work-reports.read',
      },
      {
        path: '/customers',
        label: $localize`Ügyfelek`,
        icon: 'groups',
        permission: 'customers.read',
      },
    ],
  },
  {
    label: $localize`Pénzügy`,
    items: [
      {
        path: '/invoices',
        label: $localize`Számlák`,
        icon: 'request_page',
        permission: 'finance.read',
      },
      {
        path: '/expenses',
        label: $localize`Kiadások`,
        icon: 'receipt',
        permission: 'finance.read',
      },
      {
        path: '/reports',
        label: $localize`Riportok`,
        icon: 'bar_chart',
        permission: 'reports.read',
      },
    ],
  },
  {
    label: $localize`Katalógus`,
    items: [
      {
        path: '/materials',
        label: $localize`Anyagok`,
        icon: 'inventory_2',
        permission: 'inventory.read',
      },
      {
        path: '/inventory',
        label: $localize`Készlet`,
        icon: 'warehouse',
        permission: 'inventory.read',
      },
      {
        path: '/equipment',
        label: $localize`Eszközök`,
        icon: 'handyman',
        permission: 'equipment.read',
      },
      {
        path: '/suppliers',
        label: $localize`Szállítók`,
        icon: 'local_shipping',
        permission: 'suppliers.read',
      },
      {
        path: '/norm-library',
        label: $localize`Normagyűjtemény`,
        icon: 'menu_book',
        permission: 'cost-estimation.read',
      },
      {
        path: '/rates',
        label: $localize`Díjtételek`,
        icon: 'payments',
        permission: 'cost-estimation.read',
      },
    ],
  },
  {
    label: $localize`Adminisztráció`,
    items: [
      {
        path: '/employees',
        label: $localize`Munkatársak`,
        icon: 'badge',
        permission: 'employees.read',
      },
      {
        path: '/admin/users',
        label: $localize`Felhasználók`,
        icon: 'manage_accounts',
        permission: 'users.read',
      },
      {
        path: '/admin/activity-log',
        label: $localize`Eseménynapló`,
        icon: 'history',
        permission: 'activity-log.read',
      },
    ],
  },
  {
    label: $localize`Beállítások`,
    items: [
      {
        path: '/settings/company',
        label: $localize`Cégadatok`,
        icon: 'domain',
        permission: 'settings.read',
      },
      {
        path: '/settings/reference-data',
        label: $localize`Törzsadatok`,
        icon: 'tune',
        permission: 'settings.read',
      },
    ],
  },
];
