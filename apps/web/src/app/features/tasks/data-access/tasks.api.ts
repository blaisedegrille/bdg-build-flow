import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateTaskRequest,
  ItemResponse,
  ListResponse,
  MoveTaskRequest,
  Task,
  TaskChecklistItem,
  TaskComment,
  UpdateChecklistItemRequest,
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

  move(id: string, body: MoveTaskRequest): Observable<Task> {
    return this.http
      .post<ItemResponse<Task>>(apiUrl(`tasks/${id}/move`), body)
      .pipe(map((r) => r.data));
  }

  checklist(id: string): Observable<TaskChecklistItem[]> {
    return this.http
      .get<ItemResponse<TaskChecklistItem[]>>(apiUrl(`tasks/${id}/checklist`))
      .pipe(map((r) => r.data));
  }

  addItem(id: string, text: string): Observable<TaskChecklistItem[]> {
    return this.http
      .post<ItemResponse<TaskChecklistItem[]>>(apiUrl(`tasks/${id}/checklist`), { text })
      .pipe(map((r) => r.data));
  }

  updateItem(
    id: string,
    itemId: string,
    body: UpdateChecklistItemRequest,
  ): Observable<TaskChecklistItem[]> {
    return this.http
      .patch<ItemResponse<TaskChecklistItem[]>>(apiUrl(`tasks/${id}/checklist/${itemId}`), body)
      .pipe(map((r) => r.data));
  }

  removeItem(id: string, itemId: string): Observable<TaskChecklistItem[]> {
    return this.http
      .delete<ItemResponse<TaskChecklistItem[]>>(apiUrl(`tasks/${id}/checklist/${itemId}`))
      .pipe(map((r) => r.data));
  }

  comments(id: string): Observable<TaskComment[]> {
    return this.http
      .get<ItemResponse<TaskComment[]>>(apiUrl(`tasks/${id}/comments`))
      .pipe(map((r) => r.data));
  }

  addComment(id: string, body: string): Observable<TaskComment[]> {
    return this.http
      .post<ItemResponse<TaskComment[]>>(apiUrl(`tasks/${id}/comments`), { body })
      .pipe(map((r) => r.data));
  }

  editComment(id: string, commentId: string, body: string): Observable<TaskComment[]> {
    return this.http
      .patch<ItemResponse<TaskComment[]>>(apiUrl(`tasks/${id}/comments/${commentId}`), { body })
      .pipe(map((r) => r.data));
  }

  deleteComment(id: string, commentId: string): Observable<TaskComment[]> {
    return this.http
      .delete<ItemResponse<TaskComment[]>>(apiUrl(`tasks/${id}/comments/${commentId}`))
      .pipe(map((r) => r.data));
  }
}
