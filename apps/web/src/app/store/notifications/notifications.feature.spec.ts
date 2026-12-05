import type { Notification } from '@buildflow/contracts';
import { AuthActions } from '../auth/auth.actions';
import { NotificationsActions } from './notifications.actions';
import { initialNotificationsState, notificationsFeature } from './notifications.feature';

const note = (id: string, readAt: string | null = null): Notification => ({
  id,
  type: 'task.assigned',
  title: 'Új feladat',
  body: null,
  entityType: 'task',
  entityId: 't1',
  projectId: null,
  actor: null,
  createdAt: '2026-12-01T10:00:00Z',
  readAt,
});

describe('notifications reducer', () => {
  const reduce = notificationsFeature.reducer;
  const loaded = reduce(
    initialNotificationsState,
    NotificationsActions.listLoaded({
      items: [note('a'), note('b', '2026-12-01T11:00:00Z')],
      unread: 3,
    }),
  );

  it('marks an opened notification read once', () => {
    const once = reduce(loaded, NotificationsActions.opened({ notification: note('a') }));
    expect(once.unread).toBe(2);
    expect(once.items[0]?.readAt).not.toBeNull();
    const again = reduce(once, NotificationsActions.opened({ notification: once.items[0]! }));
    expect(again.unread).toBe(2);
  });

  it('marks everything read and clears on logout', () => {
    const all = reduce(loaded, NotificationsActions.allMarkedRead());
    expect(all.unread).toBe(0);
    expect(all.items.every((n) => n.readAt)).toBe(true);
    expect(reduce(all, AuthActions.loggedOut())).toEqual(initialNotificationsState);
  });
});
