import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ProjectCommercials,
  ActivityLogEntry,
  AddProjectMemberRequest,
  ChangeProjectStatusRequest,
  CreatePhaseRequest,
  CreateProjectRequest,
  ItemResponse,
  ListResponse,
  PhaseTemplate,
  Project,
  ProjectMember,
  ProjectPhase,
  ProjectStatusChange,
  ProjectSummary,
  UpdatePhaseRequest,
  UpdateProjectRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

const data = <T>(r: ItemResponse<T>): T => r.data;
const rows = <T>(r: ListResponse<T>): T[] => r.data;

@Injectable({ providedIn: 'root' })
export class ProjectsApi {
  private readonly http = inject(HttpClient);
  private url = (path = ''): string => apiUrl(`projects${path}`);

  list(query: ListQuery): Observable<ListResponse<ProjectSummary>> {
    return this.http.get<ListResponse<ProjectSummary>>(this.url(), { params: toHttpParams(query) });
  }

  /** For pickers: open projects matching the term. */
  search(term: string): Observable<ProjectSummary[]> {
    return this.http
      .get<ListResponse<ProjectSummary>>(this.url(), {
        params: {
          search: term,
          pageSize: 20,
          category: 'lead,pre_contract,contracted,active,on_hold',
        },
      })
      .pipe(map(rows));
  }

  get(id: string): Observable<Project> {
    return this.http.get<ItemResponse<Project>>(this.url(`/${id}`)).pipe(map(data));
  }

  create(body: CreateProjectRequest): Observable<Project> {
    return this.http.post<ItemResponse<Project>>(this.url(), body).pipe(map(data));
  }

  update(id: string, body: UpdateProjectRequest): Observable<Project> {
    return this.http.patch<ItemResponse<Project>>(this.url(`/${id}`), body).pipe(map(data));
  }

  changeStatus(id: string, body: ChangeProjectStatusRequest): Observable<Project> {
    return this.http.post<ItemResponse<Project>>(this.url(`/${id}/status`), body).pipe(map(data));
  }

  statusHistory(id: string): Observable<ProjectStatusChange[]> {
    return this.http
      .get<ListResponse<ProjectStatusChange>>(this.url(`/${id}/status-history`))
      .pipe(map(rows));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(this.url(`/${id}`));
  }

  addMember(id: string, body: AddProjectMemberRequest): Observable<ProjectMember[]> {
    return this.http
      .post<ListResponse<ProjectMember>>(this.url(`/${id}/members`), body)
      .pipe(map(rows));
  }

  removeMember(id: string, employeeId: string): Observable<ProjectMember[]> {
    return this.http
      .delete<ListResponse<ProjectMember>>(this.url(`/${id}/members/${employeeId}`))
      .pipe(map(rows));
  }

  /** Contract value, budget and planned materials; parts the user may not see are null. */
  commercials(id: string, budgetId?: string): Observable<ProjectCommercials> {
    return this.http
      .get<ItemResponse<ProjectCommercials>>(this.url(`/${id}/commercials`), {
        params: budgetId ? { budgetId } : {},
      })
      .pipe(map(data));
  }

  phases(id: string): Observable<ProjectPhase[]> {
    return this.http.get<ListResponse<ProjectPhase>>(this.url(`/${id}/phases`)).pipe(map(rows));
  }

  createPhase(id: string, body: CreatePhaseRequest): Observable<ProjectPhase> {
    return this.http
      .post<ItemResponse<ProjectPhase>>(this.url(`/${id}/phases`), body)
      .pipe(map(data));
  }

  updatePhase(id: string, phaseId: string, body: UpdatePhaseRequest): Observable<ProjectPhase> {
    return this.http
      .patch<ItemResponse<ProjectPhase>>(this.url(`/${id}/phases/${phaseId}`), body)
      .pipe(map(data));
  }

  removePhase(id: string, phaseId: string): Observable<void> {
    return this.http.delete<void>(this.url(`/${id}/phases/${phaseId}`));
  }

  reorderPhases(id: string, ids: string[]): Observable<ProjectPhase[]> {
    return this.http
      .put<ListResponse<ProjectPhase>>(this.url(`/${id}/phases/order`), { ids })
      .pipe(map(rows));
  }

  phaseTemplates(): Observable<PhaseTemplate[]> {
    return this.http.get<ListResponse<PhaseTemplate>>(apiUrl('phase-templates')).pipe(map(rows));
  }

  activity(id: string, page: number, pageSize: number): Observable<ListResponse<ActivityLogEntry>> {
    return this.http.get<ListResponse<ActivityLogEntry>>(this.url(`/${id}/activity`), {
      params: { page, pageSize },
    });
  }
}
