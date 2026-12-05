import type { Notification } from '@buildflow/contracts';
import { createFeature, createReducer, on } from '@ngrx/store';
import { AuthActions } from '../auth/auth.actions';
import { NotificationsActions } from './notifications.actions';

export interface NotificationsState {
  unread: number;
  items: Notification[];
  loading: boolean;
}

export const initialNotificationsState: NotificationsState = {
  unread: 0,
  items: [],
  loading: false,
};

export const notificationsFeature = createFeature({
  name: 'notifications',
  reducer: createReducer(
    initialNotificationsState,
    on(NotificationsActions.unreadCountLoaded, (state, { unread }) => ({ ...state, unread })),
    on(NotificationsActions.panelOpened, (state) => ({ ...state, loading: true })),
    on(NotificationsActions.listLoaded, (state, { items, unread }) => ({
      ...state,
      items,
      unread,
      loading: false,
    })),
    on(NotificationsActions.listFailed, (state) => ({ ...state, loading: false })),
    on(NotificationsActions.opened, (state, { notification }) =>
      notification.readAt
        ? state
        : {
            ...state,
            unread: Math.max(0, state.unread - 1),
            items: state.items.map((n) =>
              n.id === notification.id ? { ...n, readAt: new Date().toISOString() } : n,
            ),
          },
    ),
    on(NotificationsActions.allMarkedRead, (state) => {
      const now = new Date().toISOString();
      return {
        ...state,
        unread: 0,
        items: state.items.map((n) => ({ ...n, readAt: n.readAt ?? now })),
      };
    }),
    on(AuthActions.loggedOut, AuthActions.sessionExpired, () => initialNotificationsState),
  ),
});

export const { selectUnread, selectItems, selectLoading } = notificationsFeature;
