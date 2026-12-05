import type { Routes } from '@angular/router';

export const INVENTORY_ROUTES: Routes = [
  {
    path: '',
    title: $localize`Készlet · BuildFlow`,
    loadComponent: () => import('./pages/inventory-page').then((m) => m.InventoryPage),
  },
];
