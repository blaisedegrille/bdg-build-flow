import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateTaskRequest,
  ItemResponse,
  ListResponse,
  Task,
  UpdateTaskRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

@Injectable({ providedIn: 'root' })
export class TasksApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<Task>> {
    return this.http.get<ListResponse<Task>>(apiUrl('tasks'), { params: toHttpParams(query) });
  }

  get(id: string): Observable<Task> {
    return this.http.get<ItemResponse<Task>>(apiUrl(`tasks/${id}`)).pipe(map((r) => r.data));
  }

  create(body: CreateTaskRequest): Observable<Task> {
    return this.http.post<ItemResponse<Task>>(apiUrl('tasks'), body).pipe(map((r) => r.data));
  }

  update(id: string, body: UpdateTaskRequest): Observable<Task> {
    return this.http
      .patch<ItemResponse<Task>>(apiUrl(`tasks/${id}`), body)
      .pipe(map((r) => r.data));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`tasks/${id}`));
  }
}
