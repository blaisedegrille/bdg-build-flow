import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CalendarEvent,
  CalendarItem,
  CalendarQuery,
  ItemResponse,
  SaveCalendarEventRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';

const data = <T>(r: ItemResponse<T>): T => r.data;

@Injectable({ providedIn: 'root' })
export class CalendarApi {
  private readonly http = inject(HttpClient);

  items(query: CalendarQuery): Observable<CalendarItem[]> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value) params = params.set(key, value as string);
    }
    return this.http
      .get<ItemResponse<CalendarItem[]>>(apiUrl('calendar'), { params })
      .pipe(map(data));
  }

  get(id: string): Observable<CalendarEvent> {
    return this.http
      .get<ItemResponse<CalendarEvent>>(apiUrl(`calendar/events/${id}`))
      .pipe(map(data));
  }

  save(id: string | null, body: SaveCalendarEventRequest): Observable<CalendarEvent> {
    const request = id
      ? this.http.put<ItemResponse<CalendarEvent>>(apiUrl(`calendar/events/${id}`), body)
      : this.http.post<ItemResponse<CalendarEvent>>(apiUrl('calendar/events'), body);
    return request.pipe(map(data));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`calendar/events/${id}`));
  }
}
