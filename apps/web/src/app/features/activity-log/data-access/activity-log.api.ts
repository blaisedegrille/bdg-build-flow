import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ActivityLogEntry, ListResponse } from '@buildflow/contracts';
import type { Observable } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

@Injectable({ providedIn: 'root' })
export class ActivityLogApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<ActivityLogEntry>> {
    return this.http.get<ListResponse<ActivityLogEntry>>(apiUrl('activity-log'), {
      params: toHttpParams(query),
    });
  }
}
