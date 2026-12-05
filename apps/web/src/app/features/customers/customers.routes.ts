import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const CUSTOMERS_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Ügyfelek · BuildFlow`,
    loadComponent: () => import('./pages/customers-page').then((m) => m.CustomersPage),
  },
  {
    path: ':id',
    title: $localize`Ügyfél · BuildFlow`,
    loadComponent: () => import('./pages/customer-detail-page').then((m) => m.CustomerDetailPage),
  },
];
