import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const WORK_REPORT_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Munkalapok · BuildFlow`,
    loadComponent: () => import('./pages/work-reports-page').then((m) => m.WorkReportsPage),
  },
  {
    path: 'new',
    title: $localize`Új munkalap · BuildFlow`,
    loadComponent: () => import('./pages/work-report-edit-page').then((m) => m.WorkReportEditPage),
  },
  {
    path: ':id/edit',
    title: $localize`Munkalap szerkesztése · BuildFlow`,
    loadComponent: () => import('./pages/work-report-edit-page').then((m) => m.WorkReportEditPage),
  },
  {
    path: ':id',
    title: $localize`Munkalap · BuildFlow`,
    loadComponent: () => import('./pages/work-report-page').then((m) => m.WorkReportPage),
  },
];
