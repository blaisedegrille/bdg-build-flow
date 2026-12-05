import type { Routes } from '@angular/router';
import { authGuard, guestGuard, permissionGuard } from './core/auth/guards';

export const routes: Routes = [
  {
    path: 'login',
    canMatch: [guestGuard],
    title: $localize`Bejelentkezés · BuildFlow`,
    loadComponent: () => import('./features/auth/login-page').then((m) => m.LoginPage),
  },
  {
    // Opened from invite and reset links; works signed in or out.
    path: 'auth/set-password',
    title: $localize`Jelszó beállítása · BuildFlow`,
    loadComponent: () => import('./features/auth/set-password-page').then((m) => m.SetPasswordPage),
  },
  {
    path: '',
    canMatch: [authGuard],
    loadComponent: () => import('./core/layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: $localize`Irányítópult · BuildFlow`,
        loadComponent: () =>
          import('./features/dashboard/dashboard-page').then((m) => m.DashboardPage),
      },
      {
        path: 'projects',
        canMatch: [permissionGuard('projects.read')],
        loadChildren: () =>
          import('./features/projects/projects.routes').then((m) => m.PROJECTS_ROUTES),
      },
      {
        path: 'quotations',
        canMatch: [permissionGuard('quotations.read')],
        loadChildren: () =>
          import('./features/quotations/quotations.routes').then((m) => m.QUOTATIONS_ROUTES),
      },
      {
        path: 'estimates',
        canMatch: [permissionGuard('cost-estimation.read')],
        loadChildren: () =>
          import('./features/estimates/estimates.routes').then((m) => m.ESTIMATES_ROUTES),
      },
      {
        path: 'documents',
        canMatch: [permissionGuard('documents.read')],
        loadChildren: () =>
          import('./features/documents/documents.routes').then((m) => m.DOCUMENT_ROUTES),
      },
      {
        path: 'reports',
        canMatch: [permissionGuard('reports.read')],
        loadChildren: () =>
          import('./features/reports/reports.routes').then((m) => m.REPORT_ROUTES),
      },
      {
        path: 'calendar',
        canMatch: [permissionGuard('calendar.read')],
        loadChildren: () =>
          import('./features/calendar/calendar.routes').then((m) => m.CALENDAR_ROUTES),
      },
      {
        path: 'tasks',
        canMatch: [permissionGuard('tasks.read')],
        loadChildren: () => import('./features/tasks/tasks.routes').then((m) => m.TASKS_ROUTES),
      },
      {
        path: 'customers',
        canMatch: [permissionGuard('customers.read')],
        loadChildren: () =>
          import('./features/customers/customers.routes').then((m) => m.CUSTOMERS_ROUTES),
      },
      {
        path: 'materials',
        canMatch: [permissionGuard('inventory.read')],
        loadChildren: () =>
          import('./features/catalog/catalog.routes').then((m) => m.MATERIALS_ROUTES),
      },
      {
        path: 'inventory',
        canMatch: [permissionGuard('inventory.read')],
        loadChildren: () =>
          import('./features/inventory/inventory.routes').then((m) => m.INVENTORY_ROUTES),
      },
      {
        path: 'work-reports',
        canMatch: [permissionGuard('work-reports.read')],
        loadChildren: () =>
          import('./features/work-reports/work-reports.routes').then((m) => m.WORK_REPORT_ROUTES),
      },
      {
        path: 'invoices',
        canMatch: [permissionGuard('finance.read')],
        loadChildren: () =>
          import('./features/invoices/invoices.routes').then((m) => m.INVOICE_ROUTES),
      },
      {
        path: 'expenses',
        canMatch: [permissionGuard('finance.read')],
        loadChildren: () =>
          import('./features/expenses/expenses.routes').then((m) => m.EXPENSE_ROUTES),
      },
      {
        path: 'equipment',
        canMatch: [permissionGuard('equipment.read')],
        loadChildren: () =>
          import('./features/equipment/equipment.routes').then((m) => m.EQUIPMENT_ROUTES),
      },
      {
        path: 'suppliers',
        canMatch: [permissionGuard('suppliers.read')],
        loadChildren: () =>
          import('./features/catalog/catalog.routes').then((m) => m.SUPPLIERS_ROUTES),
      },
      {
        path: 'norm-library',
        canMatch: [permissionGuard('cost-estimation.read')],
        loadChildren: () =>
          import('./features/catalog/catalog.routes').then((m) => m.NORM_LIBRARY_ROUTES),
      },
      {
        path: 'rates',
        canMatch: [permissionGuard('cost-estimation.read')],
        loadChildren: () => import('./features/catalog/catalog.routes').then((m) => m.RATES_ROUTES),
      },
      {
        path: 'employees',
        canMatch: [permissionGuard('employees.read')],
        loadChildren: () =>
          import('./features/employees/employees.routes').then((m) => m.EMPLOYEES_ROUTES),
      },
      {
        path: 'admin/users',
        canMatch: [permissionGuard('users.read')],
        loadChildren: () => import('./features/users/users.routes').then((m) => m.USERS_ROUTES),
      },
      {
        path: 'settings',
        canMatch: [permissionGuard('settings.read')],
        loadChildren: () =>
          import('./features/settings/settings.routes').then((m) => m.SETTINGS_ROUTES),
      },
      {
        path: 'admin/activity-log',
        canMatch: [permissionGuard('activity-log.read')],
        loadChildren: () =>
          import('./features/activity-log/activity-log.routes').then((m) => m.ACTIVITY_LOG_ROUTES),
      },
      {
        path: 'sync',
        title: $localize`Küldésre vár · BuildFlow`,
        loadComponent: () => import('./core/pwa/sync-page').then((m) => m.SyncPage),
      },
      {
        path: 'account',
        title: $localize`Fiókom · BuildFlow`,
        loadComponent: () => import('./features/account/account-page').then((m) => m.AccountPage),
      },
      {
        path: 'forbidden',
        title: $localize`Nincs jogosultság · BuildFlow`,
        loadComponent: () => import('./features/errors').then((m) => m.ForbiddenPage),
      },
      {
        path: '**',
        title: $localize`Nem található · BuildFlow`,
        loadComponent: () => import('./features/errors').then((m) => m.NotFoundPage),
      },
    ],
  },
  { path: '**', redirectTo: 'login' },
];
