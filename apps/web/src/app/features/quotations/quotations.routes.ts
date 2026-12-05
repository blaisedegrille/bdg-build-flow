import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const QUOTATIONS_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Ajánlatok · BuildFlow`,
    loadComponent: () => import('./pages/quotations-page').then((m) => m.QuotationsPage),
  },
  {
    path: ':id',
    title: $localize`Ajánlat · BuildFlow`,
    loadComponent: () => import('./pages/quotation-page').then((m) => m.QuotationPage),
  },
];
