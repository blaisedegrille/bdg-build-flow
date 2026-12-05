import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const ESTIMATES_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Költségvetések · BuildFlow`,
    loadComponent: () => import('./pages/estimates-page').then((m) => m.EstimatesPage),
  },
  {
    path: ':id',
    title: $localize`Költségvetés · BuildFlow`,
    loadComponent: () => import('./pages/estimate-page').then((m) => m.EstimatePage),
  },
];
