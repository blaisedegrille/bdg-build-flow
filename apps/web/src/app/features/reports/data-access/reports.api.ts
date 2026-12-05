import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ItemResponse,
  ReportExportFormat,
  ReportInfo,
  ReportQuery,
  ReportResult,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';

const params = (q: ReportQuery): Record<string, string> =>
  Object.fromEntries(Object.entries(q).filter(([, v]) => !!v)) as Record<string, string>;

/** Reports are computed on the server; the app only shows and downloads them. */
@Injectable({ providedIn: 'root' })
export class ReportsApi {
  private readonly http = inject(HttpClient);

  list(): Observable<ReportInfo[]> {
    return this.http.get<ItemResponse<ReportInfo[]>>(apiUrl('reports')).pipe(map((r) => r.data));
  }

  run(key: string, q: ReportQuery): Observable<ReportResult> {
    return this.http
      .get<ItemResponse<ReportResult>>(apiUrl(`reports/${key}`), { params: params(q) })
      .pipe(map((r) => r.data));
  }

  export(key: string, q: ReportQuery, format: ReportExportFormat): Observable<Blob> {
    return this.http.get(apiUrl(`reports/${key}/export`), {
      params: { ...params(q), format },
      responseType: 'blob',
    });
  }
}
