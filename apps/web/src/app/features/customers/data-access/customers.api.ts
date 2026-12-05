import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateCustomerRequest,
  Customer,
  CustomerSummary,
  ItemResponse,
  ListResponse,
  UpdateCustomerRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

@Injectable({ providedIn: 'root' })
export class CustomersApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<CustomerSummary>> {
    return this.http.get<ListResponse<CustomerSummary>>(apiUrl('customers'), {
      params: toHttpParams(query),
    });
  }

  /** For pickers: first matches by name. */
  search(term: string): Observable<CustomerSummary[]> {
    return this.http
      .get<ListResponse<CustomerSummary>>(apiUrl('customers'), {
        params: { search: term, pageSize: 20, active: 'true' },
      })
      .pipe(map((r) => r.data));
  }

  get(id: string): Observable<Customer> {
    return this.http
      .get<ItemResponse<Customer>>(apiUrl(`customers/${id}`))
      .pipe(map((r) => r.data));
  }

  create(body: CreateCustomerRequest): Observable<Customer> {
    return this.http
      .post<ItemResponse<Customer>>(apiUrl('customers'), body)
      .pipe(map((r) => r.data));
  }

  update(id: string, body: UpdateCustomerRequest): Observable<Customer> {
    return this.http
      .patch<ItemResponse<Customer>>(apiUrl(`customers/${id}`), body)
      .pipe(map((r) => r.data));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`customers/${id}`));
  }
}
