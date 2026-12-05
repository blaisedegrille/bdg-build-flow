import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateQuotationRequest,
  ItemResponse,
  ListResponse,
  Quotation,
  QuotationDecisionRequest,
  QuotationSummary,
  UpdateQuotationDraftRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

@Injectable({ providedIn: 'root' })
export class QuotationsApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<QuotationSummary>> {
    return this.http.get<ListResponse<QuotationSummary>>(apiUrl('quotations'), {
      params: toHttpParams(query),
    });
  }

  get(id: string, revisionId?: string): Observable<Quotation> {
    return this.http
      .get<ItemResponse<Quotation>>(apiUrl(`quotations/${id}`), {
        params: revisionId ? { revisionId } : {},
      })
      .pipe(map((r) => r.data));
  }

  create(body: CreateQuotationRequest): Observable<Quotation> {
    return this.http
      .post<ItemResponse<Quotation>>(apiUrl('quotations'), body)
      .pipe(map((r) => r.data));
  }

  update(id: string, body: UpdateQuotationDraftRequest): Observable<Quotation> {
    return this.http
      .patch<ItemResponse<Quotation>>(apiUrl(`quotations/${id}`), body)
      .pipe(map((r) => r.data));
  }

  private action(id: string, action: string, body: object): Observable<Quotation> {
    return this.http
      .post<ItemResponse<Quotation>>(apiUrl(`quotations/${id}/${action}`), body)
      .pipe(map((r) => r.data));
  }

  send(id: string, version: number): Observable<Quotation> {
    return this.action(id, 'send', { version });
  }

  revise(id: string, version: number): Observable<Quotation> {
    return this.action(id, 'revise', { version });
  }

  cancel(id: string, version: number): Observable<Quotation> {
    return this.action(id, 'cancel', { version });
  }

  decide(id: string, body: QuotationDecisionRequest): Observable<Quotation> {
    return this.action(id, 'decision', body);
  }

  duplicate(id: string, revisionId?: string): Observable<Quotation> {
    return this.http
      .post<ItemResponse<Quotation>>(apiUrl(`quotations/${id}/duplicate`), null, {
        params: revisionId ? { revisionId } : {},
      })
      .pipe(map((r) => r.data));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`quotations/${id}`));
  }

  /** The PDF as a blob, so the access token header is sent with the download. */
  pdf(id: string, revisionId?: string): Observable<Blob> {
    return this.http.get(apiUrl(`quotations/${id}/pdf`), {
      params: revisionId ? { revisionId } : {},
      responseType: 'blob',
    });
  }
}
