import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CompanyProfile,
  CreateProjectStatusRequest,
  CreateUnitRequest,
  CreateVatRateRequest,
  ItemResponse,
  ListResponse,
  ProjectStatus,
  Unit,
  UpdateCompanyRequest,
  UpdateProjectStatusRequest,
  UpdateUnitRequest,
  UpdateVatRateRequest,
  VatRate,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';

const data = <T>(r: ItemResponse<T>): T => r.data;
const list = <T>(r: ListResponse<T>): T[] => r.data;

@Injectable({ providedIn: 'root' })
export class SettingsApi {
  private readonly http = inject(HttpClient);

  company(): Observable<CompanyProfile> {
    return this.http.get<ItemResponse<CompanyProfile>>(apiUrl('company')).pipe(map(data));
  }

  updateCompany(body: UpdateCompanyRequest): Observable<CompanyProfile> {
    return this.http.patch<ItemResponse<CompanyProfile>>(apiUrl('company'), body).pipe(map(data));
  }

  uploadLogo(file: File): Observable<CompanyProfile> {
    const form = new FormData();
    form.append('file', file);
    return this.http
      .put<ItemResponse<CompanyProfile>>(apiUrl('company/logo'), form)
      .pipe(map(data));
  }

  removeLogo(): Observable<CompanyProfile> {
    return this.http.delete<ItemResponse<CompanyProfile>>(apiUrl('company/logo')).pipe(map(data));
  }

  units(includeInactive = false): Observable<Unit[]> {
    return this.http
      .get<ListResponse<Unit>>(apiUrl('units'), {
        params: includeInactive ? { include: 'all' } : {},
      })
      .pipe(map(list));
  }

  createUnit(body: CreateUnitRequest): Observable<Unit> {
    return this.http.post<ItemResponse<Unit>>(apiUrl('units'), body).pipe(map(data));
  }

  updateUnit(id: string, body: UpdateUnitRequest): Observable<Unit> {
    return this.http.patch<ItemResponse<Unit>>(apiUrl(`units/${id}`), body).pipe(map(data));
  }

  vatRates(includeInactive = false): Observable<VatRate[]> {
    return this.http
      .get<ListResponse<VatRate>>(apiUrl('vat-rates'), {
        params: includeInactive ? { include: 'all' } : {},
      })
      .pipe(map(list));
  }

  createVatRate(body: CreateVatRateRequest): Observable<VatRate> {
    return this.http.post<ItemResponse<VatRate>>(apiUrl('vat-rates'), body).pipe(map(data));
  }

  updateVatRate(id: string, body: UpdateVatRateRequest): Observable<VatRate> {
    return this.http.patch<ItemResponse<VatRate>>(apiUrl(`vat-rates/${id}`), body).pipe(map(data));
  }

  projectStatuses(includeInactive = false): Observable<ProjectStatus[]> {
    return this.http
      .get<ListResponse<ProjectStatus>>(apiUrl('project-statuses'), {
        params: includeInactive ? { include: 'all' } : {},
      })
      .pipe(map(list));
  }

  createProjectStatus(body: CreateProjectStatusRequest): Observable<ProjectStatus> {
    return this.http
      .post<ItemResponse<ProjectStatus>>(apiUrl('project-statuses'), body)
      .pipe(map(data));
  }

  updateProjectStatus(id: string, body: UpdateProjectStatusRequest): Observable<ProjectStatus> {
    return this.http
      .patch<ItemResponse<ProjectStatus>>(apiUrl(`project-statuses/${id}`), body)
      .pipe(map(data));
  }
}
