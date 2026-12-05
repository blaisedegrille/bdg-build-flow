import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ItemResponse, ListResponse, Notification, UnreadCount } from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../api/api-url';

/** The signed-in user's notification inbox. */
@Injectable({ providedIn: 'root' })
export class NotificationsApi {
  private readonly http = inject(HttpClient);

  list(pageSize = 20, unreadOnly = false): Observable<ListResponse<Notification>> {
    return this.http.get<ListResponse<Notification>>(apiUrl('notifications'), {
      params: { page: 1, pageSize, ...(unreadOnly ? { unreadOnly: 'true' } : {}) },
    });
  }

  unreadCount(): Observable<number> {
    return this.http
      .get<ItemResponse<UnreadCount>>(apiUrl('notifications/unread-count'))
      .pipe(map((r) => r.data.unread));
  }

  markRead(id: string): Observable<void> {
    return this.http.post<void>(apiUrl(`notifications/${id}/read`), null);
  }

  markAllRead(): Observable<void> {
    return this.http.post<void>(apiUrl('notifications/read-all'), null);
  }
}

/** Where a notification leads in the app. */
export function notificationLink(
  n: Pick<Notification, 'entityType' | 'entityId'>,
): { commands: string[]; queryParams?: Record<string, string> } | null {
  if (!n.entityType || !n.entityId) return null;
  switch (n.entityType) {
    case 'task':
      return { commands: ['/tasks'], queryParams: { task: n.entityId } };
    case 'work_report':
      return { commands: ['/work-reports', n.entityId] };
    case 'project':
      return { commands: ['/projects', n.entityId] };
    case 'quotation':
      return { commands: ['/quotations', n.entityId] };
    case 'equipment':
      return { commands: ['/equipment', n.entityId] };
    case 'invoice':
      return { commands: ['/invoices', n.entityId] };
    case 'material':
      return { commands: ['/materials', n.entityId] };
  }
}
