import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ItemResponse,
  ListResponse,
  SaveWorkReportRequest,
  WorkReport,
  WorkReportSummary,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

const data = <T>(r: ItemResponse<T>): T => r.data;

/** Work reports: recording, submitting and reviewing a day's work on a project. */
@Injectable({ providedIn: 'root' })
export class WorkReportsApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<WorkReportSummary>> {
    return this.http.get<ListResponse<WorkReportSummary>>(apiUrl('work-reports'), {
      params: toHttpParams(query),
    });
  }

  get(id: string): Observable<WorkReport> {
    return this.http.get<ItemResponse<WorkReport>>(apiUrl(`work-reports/${id}`)).pipe(map(data));
  }

  save(id: string | null, body: SaveWorkReportRequest): Observable<WorkReport> {
    const request = id
      ? this.http.put<ItemResponse<WorkReport>>(apiUrl(`work-reports/${id}`), body)
      : this.http.post<ItemResponse<WorkReport>>(apiUrl('work-reports'), body);
    return request.pipe(map(data));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`work-reports/${id}`));
  }

  submit(id: string, version: number): Observable<WorkReport> {
    return this.action(id, 'submit', { version });
  }

  approve(id: string, version: number): Observable<WorkReport> {
    return this.action(id, 'approve', { version });
  }

  reject(id: string, version: number, reason: string): Observable<WorkReport> {
    return this.action(id, 'reject', { version, reason });
  }

  reopen(id: string, version: number, reason: string): Observable<WorkReport> {
    return this.action(id, 'reopen', { version, reason });
  }

  private action(id: string, name: string, body: object): Observable<WorkReport> {
    return this.http
      .post<ItemResponse<WorkReport>>(apiUrl(`work-reports/${id}/${name}`), body)
      .pipe(map(data));
  }
}
