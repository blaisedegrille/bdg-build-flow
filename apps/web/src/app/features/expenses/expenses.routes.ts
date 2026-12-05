import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';
import { permissionGuard } from '../../core/auth/guards';

export const EXPENSE_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Kiadások · BuildFlow`,
    loadComponent: () => import('./pages/expenses-page').then((m) => m.ExpensesPage),
  },
  {
    path: 'new',
    canMatch: [permissionGuard('finance.manage')],
    title: $localize`Új kiadás · BuildFlow`,
    loadComponent: () => import('./pages/expense-edit-page').then((m) => m.ExpenseEditPage),
  },
  {
    path: ':id/edit',
    canMatch: [permissionGuard('finance.manage')],
    title: $localize`Kiadás szerkesztése · BuildFlow`,
    loadComponent: () => import('./pages/expense-edit-page').then((m) => m.ExpenseEditPage),
  },
  {
    path: ':id',
    title: $localize`Kiadás · BuildFlow`,
    loadComponent: () => import('./pages/expense-page').then((m) => m.ExpensePage),
  },
];
