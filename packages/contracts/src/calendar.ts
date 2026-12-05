export const CALENDAR_EVENT_TYPES = ['site_visit', 'meeting', 'deadline', 'other'] as const;
export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number];

/** Where a calendar entry comes from. Only `event` is stored as a calendar event. */
export const CALENDAR_ITEM_KINDS = [
  'event',
  'task',
  'project',
  'phase',
  'maintenance',
  'equipment_return',
] as const;
export type CalendarItemKind = (typeof CALENDAR_ITEM_KINDS)[number];

/** One entry of the combined calendar. */
export interface CalendarItem {
  kind: CalendarItemKind;
  /** The id of the source row: event, task, project, phase, maintenance plan, assignment. */
  id: string;
  title: string;
  /** All-day: `YYYY-MM-DD`; otherwise an ISO timestamp. */
  start: string;
  /** Inclusive: the last day of an all-day entry, or the end timestamp. */
  end: string;
  allDay: boolean;
  eventType: CalendarEventType | null;
  /** Task status for tasks, phase status for phases. */
  status: string | null;
  project: { id: string; projectNo: string; name: string } | null;
  equipment: { id: string; name: string } | null;
}

export interface CalendarQuery {
  /** Inclusive dates, at most 92 days apart. */
  from: string;
  to: string;
  projectId?: string;
  /** Employee id, or `me`: only what that person attends, is assigned to or manages. */
  employeeId?: string;
  /** Comma-separated kinds; all by default. */
  kinds?: string;
}

export interface CalendarEvent {
  id: string;
  type: CalendarEventType;
  title: string;
  description: string | null;
  /** See CalendarItem.start / end. */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  project: { id: string; projectNo: string; name: string } | null;
  customer: { id: string; name: string } | null;
  attendees: { id: string; fullName: string }[];
  createdBy: { id: string; fullName: string } | null;
  createdAt: string;
  version: number;
}

export interface SaveCalendarEventRequest {
  type: CalendarEventType;
  title: string;
  description?: string | null;
  /** All-day: `YYYY-MM-DD`; otherwise an ISO timestamp with offset. */
  start: string;
  end: string;
  allDay: boolean;
  location?: string | null;
  projectId?: string | null;
  customerId?: string | null;
  attendeeIds: string[];
  /** Required when updating. */
  version?: number;
}
