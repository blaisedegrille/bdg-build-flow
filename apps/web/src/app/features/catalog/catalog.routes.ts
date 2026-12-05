import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

/** Phase 3b master data; each list is mounted under its own top-level path. */
export const SUPPLIERS_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Szállítók · BuildFlow`,
    loadComponent: () => import('./pages/suppliers-page').then((m) => m.SuppliersPage),
  },
  {
    path: ':id',
    title: $localize`Szállító · BuildFlow`,
    loadComponent: () => import('./pages/supplier-page').then((m) => m.SupplierPage),
  },
];

export const MATERIALS_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Anyagok · BuildFlow`,
    loadComponent: () => import('./pages/materials-page').then((m) => m.MaterialsPage),
  },
  {
    path: ':id',
    title: $localize`Anyag · BuildFlow`,
    loadComponent: () => import('./pages/material-page').then((m) => m.MaterialPage),
  },
];

export const NORM_LIBRARY_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Normagyűjtemény · BuildFlow`,
    loadComponent: () => import('./pages/templates-page').then((m) => m.TemplatesPage),
  },
  {
    path: ':id',
    title: $localize`Normatétel · BuildFlow`,
    loadComponent: () => import('./pages/template-page').then((m) => m.TemplatePage),
  },
];

export const RATES_ROUTES: Routes = [
  {
    path: '',
    title: $localize`Díjtételek · BuildFlow`,
    loadComponent: () => import('./pages/rates-page').then((m) => m.RatesPage),
  },
];
