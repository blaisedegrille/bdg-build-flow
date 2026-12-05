import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const PROJECTS_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Projektek · BuildFlow`,
    loadComponent: () => import('./pages/projects-page').then((m) => m.ProjectsPage),
  },
  {
    path: ':id',
    title: $localize`Projekt · BuildFlow`,
    loadComponent: () => import('./pages/project-detail-page').then((m) => m.ProjectDetailPage),
  },
];
