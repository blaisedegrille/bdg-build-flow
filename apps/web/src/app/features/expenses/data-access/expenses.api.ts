import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CalculateExpenseRequest,
  Expense,
  ExpenseCalculation,
  ExpenseSummary,
  ItemResponse,
  ListResponse,
  SaveExpenseRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

const data = <T>(r: ItemResponse<T>): T => r.data;

/** Expenses: supplier invoices and receipts, allocated to projects, stock or overhead. */
@Injectable({ providedIn: 'root' })
export class ExpensesApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<ExpenseSummary>> {
    return this.http.get<ListResponse<ExpenseSummary>>(apiUrl('expenses'), {
      params: toHttpParams(query),
    });
  }

  get(id: string): Observable<Expense> {
    return this.http.get<ItemResponse<Expense>>(apiUrl(`expenses/${id}`)).pipe(map(data));
  }

  save(id: string | null, body: SaveExpenseRequest): Observable<Expense> {
    const request = id
      ? this.http.put<ItemResponse<Expense>>(apiUrl(`expenses/${id}`), body)
      : this.http.post<ItemResponse<Expense>>(apiUrl('expenses'), body);
    return request.pipe(map(data));
  }

  calculate(body: CalculateExpenseRequest): Observable<ExpenseCalculation> {
    return this.http
      .post<ItemResponse<ExpenseCalculation>>(apiUrl('expenses/calculate'), body)
      .pipe(map(data));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`expenses/${id}`));
  }

  post(id: string, version: number): Observable<Expense> {
    return this.http
      .post<ItemResponse<Expense>>(apiUrl(`expenses/${id}/post`), { version })
      .pipe(map(data));
  }

  void(id: string, version: number, reason: string): Observable<Expense> {
    return this.http
      .post<ItemResponse<Expense>>(apiUrl(`expenses/${id}/void`), { version, reason })
      .pipe(map(data));
  }
}
