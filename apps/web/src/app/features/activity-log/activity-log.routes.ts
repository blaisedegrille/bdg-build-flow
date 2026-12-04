import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const ACTIVITY_LOG_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Eseménynapló · BuildFlow`,
    loadComponent: () => import('./pages/activity-log-page').then((m) => m.ActivityLogPage),
  },
];
