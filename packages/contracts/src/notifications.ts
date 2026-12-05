/** Kinds of in-app notification. Events, then the hourly scheduled checks. */
export const NOTIFICATION_TYPES = [
  'task.assigned',
  'task.commented',
  'work_report.submitted',
  'work_report.approved',
  'work_report.rejected',
  'project.status_changed',
  'quotation.decided',
  'task.due_soon',
  'task.overdue',
  'equipment.maintenance_due',
  'invoice.overdue',
  'inventory.low_stock',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** What a notification opens. */
export const NOTIFICATION_ENTITY_TYPES = [
  'task',
  'work_report',
  'project',
  'quotation',
  'equipment',
  'invoice',
  'material',
] as const;
export type NotificationEntityType = (typeof NOTIFICATION_ENTITY_TYPES)[number];

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  entityType: NotificationEntityType | null;
  entityId: string | null;
  projectId: string | null;
  actor: { id: string; fullName: string } | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationQuery {
  page?: number;
  pageSize?: number;
  unreadOnly?: boolean;
}

export interface UnreadCount {
  unread: number;
}
