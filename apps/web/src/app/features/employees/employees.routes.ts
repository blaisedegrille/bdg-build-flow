import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const EMPLOYEES_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Munkatársak · BuildFlow`,
    loadComponent: () => import('./pages/employees-page').then((m) => m.EmployeesPage),
  },
];
