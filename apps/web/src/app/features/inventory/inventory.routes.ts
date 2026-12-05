import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const INVENTORY_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Készlet · BuildFlow`,
    loadComponent: () => import('./pages/inventory-page').then((m) => m.InventoryPage),
  },
];
