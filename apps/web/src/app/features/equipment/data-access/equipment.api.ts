import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AssignEquipmentRequest,
  ChangeEquipmentStatusRequest,
  CreateEquipmentRequest,
  CreateServiceRecordRequest,
  EquipmentCategory,
  EquipmentDetail,
  EquipmentSummary,
  ItemResponse,
  ListResponse,
  MaintenancePlan,
  ReturnEquipmentRequest,
  SaveEquipmentCategoryRequest,
  SaveMaintenancePlanRequest,
  ServiceRecord,
  UpdateEquipmentRequest,
  UpdateServiceRecordRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

const data = <T>(r: ItemResponse<T>): T => r.data;

/** The equipment register, assignments, maintenance plans and service records. */
@Injectable({ providedIn: 'root' })
export class EquipmentApi {
  private readonly http = inject(HttpClient);

  categories(): Observable<EquipmentCategory[]> {
    return this.http
      .get<ListResponse<EquipmentCategory>>(apiUrl('equipment-categories'))
      .pipe(map((r) => r.data));
  }

  saveCategory(
    id: string | null,
    body: SaveEquipmentCategoryRequest,
  ): Observable<EquipmentCategory> {
    const request = id
      ? this.http.patch<ItemResponse<EquipmentCategory>>(apiUrl(`equipment-categories/${id}`), body)
      : this.http.post<ItemResponse<EquipmentCategory>>(apiUrl('equipment-categories'), body);
    return request.pipe(map(data));
  }

  removeCategory(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`equipment-categories/${id}`));
  }

  list(query: ListQuery): Observable<ListResponse<EquipmentSummary>> {
    return this.http.get<ListResponse<EquipmentSummary>>(apiUrl('equipment'), {
      params: toHttpParams(query),
    });
  }

  get(id: string): Observable<EquipmentDetail> {
    return this.http.get<ItemResponse<EquipmentDetail>>(apiUrl(`equipment/${id}`)).pipe(map(data));
  }

  create(body: CreateEquipmentRequest): Observable<EquipmentDetail> {
    return this.http.post<ItemResponse<EquipmentDetail>>(apiUrl('equipment'), body).pipe(map(data));
  }

  update(id: string, body: UpdateEquipmentRequest): Observable<EquipmentDetail> {
    return this.http
      .patch<ItemResponse<EquipmentDetail>>(apiUrl(`equipment/${id}`), body)
      .pipe(map(data));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`equipment/${id}`));
  }

  changeStatus(id: string, body: ChangeEquipmentStatusRequest): Observable<EquipmentDetail> {
    return this.action(id, 'status', body);
  }

  assign(id: string, body: AssignEquipmentRequest): Observable<EquipmentDetail> {
    return this.action(id, 'assign', body);
  }

  transfer(id: string, body: AssignEquipmentRequest): Observable<EquipmentDetail> {
    return this.action(id, 'transfer', body);
  }

  returnItem(id: string, body: ReturnEquipmentRequest): Observable<EquipmentDetail> {
    return this.action(id, 'return', body);
  }

  savePlan(
    id: string,
    planId: string | null,
    body: SaveMaintenancePlanRequest,
  ): Observable<MaintenancePlan[]> {
    const url = apiUrl(planId ? `equipment/${id}/plans/${planId}` : `equipment/${id}/plans`);
    const request = planId
      ? this.http.patch<ListResponse<MaintenancePlan>>(url, body)
      : this.http.post<ListResponse<MaintenancePlan>>(url, body);
    return request.pipe(map((r) => r.data));
  }

  removePlan(id: string, planId: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`equipment/${id}/plans/${planId}`));
  }

  createRecord(id: string, body: CreateServiceRecordRequest): Observable<ServiceRecord> {
    return this.http
      .post<ItemResponse<ServiceRecord>>(apiUrl(`equipment/${id}/service-records`), body)
      .pipe(map(data));
  }

  updateRecord(
    id: string,
    recordId: string,
    body: UpdateServiceRecordRequest,
  ): Observable<ServiceRecord> {
    return this.http
      .patch<ItemResponse<ServiceRecord>>(
        apiUrl(`equipment/${id}/service-records/${recordId}`),
        body,
      )
      .pipe(map(data));
  }

  private action(id: string, path: string, body: object): Observable<EquipmentDetail> {
    return this.http
      .post<ItemResponse<EquipmentDetail>>(apiUrl(`equipment/${id}/${path}`), body)
      .pipe(map(data));
  }
}
