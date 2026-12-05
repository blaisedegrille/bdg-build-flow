import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const INVOICE_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Számlák · BuildFlow`,
    loadComponent: () => import('./pages/invoices-page').then((m) => m.InvoicesPage),
  },
  {
    path: ':id',
    title: $localize`Számla · BuildFlow`,
    loadComponent: () => import('./pages/invoice-page').then((m) => m.InvoicePage),
  },
];
