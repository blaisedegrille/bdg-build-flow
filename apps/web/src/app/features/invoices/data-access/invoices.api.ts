import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  Expense,
  Invoice,
  InvoiceSummary,
  ItemResponse,
  ListResponse,
  RecordPaymentRequest,
  SaveInvoiceRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

const data = <T>(r: ItemResponse<T>): T => r.data;

/** Outgoing invoices and the payments matched to invoices and expenses. */
@Injectable({ providedIn: 'root' })
export class InvoicesApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<InvoiceSummary>> {
    return this.http.get<ListResponse<InvoiceSummary>>(apiUrl('invoices'), {
      params: toHttpParams(query),
    });
  }

  get(id: string): Observable<Invoice> {
    return this.http.get<ItemResponse<Invoice>>(apiUrl(`invoices/${id}`)).pipe(map(data));
  }

  save(id: string | null, body: SaveInvoiceRequest): Observable<Invoice> {
    const request = id
      ? this.http.put<ItemResponse<Invoice>>(apiUrl(`invoices/${id}`), body)
      : this.http.post<ItemResponse<Invoice>>(apiUrl('invoices'), body);
    return request.pipe(map(data));
  }

  cancel(id: string, version: number, reason: string): Observable<Invoice> {
    return this.http
      .post<ItemResponse<Invoice>>(apiUrl(`invoices/${id}/cancel`), { version, reason })
      .pipe(map(data));
  }

  payInvoice(id: string, body: RecordPaymentRequest): Observable<Invoice> {
    return this.http
      .post<ItemResponse<Invoice>>(apiUrl(`invoices/${id}/payments`), body)
      .pipe(map(data));
  }

  payExpense(id: string, body: RecordPaymentRequest): Observable<Expense> {
    return this.http
      .post<ItemResponse<Expense>>(apiUrl(`expenses/${id}/payments`), body)
      .pipe(map(data));
  }

  reversePayment(id: string, reason: string): Observable<{ kind: string; id: string }> {
    return this.http
      .post<ItemResponse<{ kind: string; id: string }>>(apiUrl(`payments/${id}/reverse`), {
        reason,
      })
      .pipe(map(data));
  }
}
