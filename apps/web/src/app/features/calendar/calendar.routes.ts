import type { Routes } from '@angular/router';

export const CALENDAR_ROUTES: Routes = [
  {
    path: '',
    title: $localize`Naptár · BuildFlow`,
    loadComponent: () => import('./pages/calendar-page').then((m) => m.CalendarPage),
  },
];
