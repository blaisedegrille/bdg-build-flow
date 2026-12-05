import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const TASKS_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Feladatok · BuildFlow`,
    loadComponent: () => import('./pages/tasks-page').then((m) => m.TasksPage),
  },
];
