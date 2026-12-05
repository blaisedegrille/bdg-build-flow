import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const DOCUMENT_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Dokumentumok · BuildFlow`,
    loadComponent: () => import('./pages/documents-page').then((m) => m.DocumentsPage),
  },
];
