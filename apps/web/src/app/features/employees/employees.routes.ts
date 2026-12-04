import type { Routes } from '@angular/router';

export const EMPLOYEES_ROUTES: Routes = [
  {
    path: '',
    title: $localize`Munkatársak · BuildFlow`,
    loadComponent: () => import('./pages/employees-page').then((m) => m.EmployeesPage),
  },
];
