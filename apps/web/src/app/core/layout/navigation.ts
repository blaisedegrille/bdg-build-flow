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
      { path: '/tasks', label: $localize`Feladatok`, icon: 'task_alt', permission: 'tasks.read' },
      {
        path: '/customers',
        label: $localize`Ügyfelek`,
        icon: 'groups',
        permission: 'customers.read',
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
