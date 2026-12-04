import type { Routes } from '@angular/router';

export const SETTINGS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'company' },
  {
    path: 'company',
    title: $localize`Cégadatok · BuildFlow`,
    loadComponent: () => import('./pages/company-settings-page').then((m) => m.CompanySettingsPage),
  },
  {
    path: 'reference-data',
    title: $localize`Törzsadatok · BuildFlow`,
    loadComponent: () => import('./pages/reference-data-page').then((m) => m.ReferenceDataPage),
  },
];
