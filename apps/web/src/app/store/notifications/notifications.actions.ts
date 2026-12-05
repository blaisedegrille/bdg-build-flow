import type { Notification } from '@buildflow/contracts';
import { createActionGroup, emptyProps, props } from '@ngrx/store';

export const NotificationsActions = createActionGroup({
  source: 'Notifications',
  events: {
    'Unread Count Loaded': props<{ unread: number }>(),
    /** The bell's panel opened: load the latest notifications. */
    'Panel Opened': emptyProps(),
    'List Loaded': props<{ items: Notification[]; unread: number }>(),
    'List Failed': emptyProps(),
    /** A notification was clicked: mark it read and open its record. */
    Opened: props<{ notification: Notification }>(),
    'Mark All Read': emptyProps(),
    'All Marked Read': emptyProps(),
  },
});
