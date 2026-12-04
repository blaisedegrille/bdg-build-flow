import type { Routes } from '@angular/router';
import { providePaginatorIntl } from '../../core/ui/material-intl';

export const USERS_ROUTES: Routes = [
  {
    path: '',
    providers: [providePaginatorIntl()],
    title: $localize`Felhasználók · BuildFlow`,
    loadComponent: () => import('./pages/users-page').then((m) => m.UsersPage),
  },
];
