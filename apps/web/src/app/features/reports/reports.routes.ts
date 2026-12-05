import type { Routes } from '@angular/router';

export const REPORT_ROUTES: Routes = [
  {
    path: '',
    title: $localize`Riportok · BuildFlow`,
    loadComponent: () => import('./pages/reports-page').then((m) => m.ReportsPage),
  },
  {
    path: ':key',
    title: $localize`Riport · BuildFlow`,
    loadComponent: () => import('./pages/report-page').then((m) => m.ReportPage),
  },
];
