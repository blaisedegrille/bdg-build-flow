import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateEmployeeRequest,
  Employee,
  ItemResponse,
  ListResponse,
  UpdateEmployeeRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

@Injectable({ providedIn: 'root' })
export class EmployeesApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<Employee>> {
    return this.http.get<ListResponse<Employee>>(apiUrl('employees'), {
      params: toHttpParams(query),
    });
  }

  get(id: string): Observable<Employee> {
    return this.http
      .get<ItemResponse<Employee>>(apiUrl(`employees/${id}`))
      .pipe(map((r) => r.data));
  }

  create(body: CreateEmployeeRequest): Observable<Employee> {
    return this.http
      .post<ItemResponse<Employee>>(apiUrl('employees'), body)
      .pipe(map((r) => r.data));
  }

  update(id: string, body: UpdateEmployeeRequest): Observable<Employee> {
    return this.http
      .patch<ItemResponse<Employee>>(apiUrl(`employees/${id}`), body)
      .pipe(map((r) => r.data));
  }
}
