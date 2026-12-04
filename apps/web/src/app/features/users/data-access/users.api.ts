import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateUserRequest,
  CreateUserResponse,
  ItemResponse,
  ListResponse,
  PasswordLink,
  RoleDetail,
  UpdateUserRequest,
  UserDetail,
  UserSummary,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private readonly http = inject(HttpClient);

  list(query: ListQuery): Observable<ListResponse<UserSummary>> {
    return this.http.get<ListResponse<UserSummary>>(apiUrl('users'), {
      params: toHttpParams(query),
    });
  }

  get(id: string): Observable<UserDetail> {
    return this.http.get<ItemResponse<UserDetail>>(apiUrl(`users/${id}`)).pipe(map((r) => r.data));
  }

  create(body: CreateUserRequest): Observable<CreateUserResponse> {
    return this.http
      .post<ItemResponse<CreateUserResponse>>(apiUrl('users'), body)
      .pipe(map((r) => r.data));
  }

  update(id: string, body: UpdateUserRequest): Observable<UserDetail> {
    return this.http
      .patch<ItemResponse<UserDetail>>(apiUrl(`users/${id}`), body)
      .pipe(map((r) => r.data));
  }

  createPasswordLink(id: string): Observable<PasswordLink> {
    return this.http
      .post<ItemResponse<PasswordLink>>(apiUrl(`users/${id}/password-link`), null)
      .pipe(map((r) => r.data));
  }

  roles(): Observable<RoleDetail[]> {
    return this.http.get<ListResponse<RoleDetail>>(apiUrl('roles')).pipe(map((r) => r.data));
  }
}
