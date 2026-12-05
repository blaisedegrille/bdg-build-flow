import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const EQUIPMENT_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Eszközök · BuildFlow`,
    loadComponent: () => import('./pages/equipment-list-page').then((m) => m.EquipmentListPage),
  },
  {
    path: ':id',
    title: $localize`Eszköz · BuildFlow`,
    loadComponent: () => import('./pages/equipment-page').then((m) => m.EquipmentPage),
  },
];
