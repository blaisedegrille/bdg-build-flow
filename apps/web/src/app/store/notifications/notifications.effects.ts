import { DOCUMENT } from '@angular/common';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import {
  EMPTY,
  catchError,
  exhaustMap,
  filter,
  fromEvent,
  map,
  merge,
  of,
  switchMap,
  takeUntil,
  tap,
  timer,
} from 'rxjs';
import { NotificationsApi, notificationLink } from '../../core/notifications/notifications-api';
import { AuthActions } from '../auth/auth.actions';
import { NotificationsActions } from './notifications.actions';

const POLL_MS = 60_000;

/** While signed in: the unread count every minute, and at once when the tab is shown again. */
export const pollUnread$ = createEffect(
  (actions$ = inject(Actions), api = inject(NotificationsApi), document = inject(DOCUMENT)) =>
    actions$.pipe(
      ofType(AuthActions.sessionRestored, AuthActions.loginSucceeded),
      switchMap(() =>
        merge(
          timer(0, POLL_MS),
          fromEvent(document, 'visibilitychange').pipe(filter(() => !document.hidden)),
        ).pipe(
          filter(() => !document.hidden),
          exhaustMap(() => api.unreadCount().pipe(catchError(() => EMPTY))),
          map((unread) => NotificationsActions.unreadCountLoaded({ unread })),
          takeUntil(actions$.pipe(ofType(AuthActions.loggedOut, AuthActions.sessionExpired))),
        ),
      ),
    ),
  { functional: true },
);

export const loadList$ = createEffect(
  (actions$ = inject(Actions), api = inject(NotificationsApi)) =>
    actions$.pipe(
      ofType(NotificationsActions.panelOpened),
      switchMap(() =>
        api.list(20).pipe(
          switchMap((page) =>
            api
              .unreadCount()
              .pipe(map((unread) => NotificationsActions.listLoaded({ items: page.data, unread }))),
          ),
          catchError(() => of(NotificationsActions.listFailed())),
        ),
      ),
    ),
  { functional: true },
);

export const open$ = createEffect(
  (actions$ = inject(Actions), api = inject(NotificationsApi), router = inject(Router)) =>
    actions$.pipe(
      ofType(NotificationsActions.opened),
      tap(({ notification }) => {
        if (!notification.readAt)
          api.markRead(notification.id).subscribe({ error: () => undefined });
        const link = notificationLink(notification);
        if (link) void router.navigate(link.commands, { queryParams: link.queryParams });
      }),
    ),
  { functional: true, dispatch: false },
);

export const markAllRead$ = createEffect(
  (actions$ = inject(Actions), api = inject(NotificationsApi)) =>
    actions$.pipe(
      ofType(NotificationsActions.markAllRead),
      exhaustMap(() =>
        api.markAllRead().pipe(
          map(() => NotificationsActions.allMarkedRead()),
          catchError(() => EMPTY),
        ),
      ),
    ),
  { functional: true },
);
