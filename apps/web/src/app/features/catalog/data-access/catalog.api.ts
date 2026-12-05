import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddLaborRateRequest,
  CreateMaterialRequest,
  CreateSupplierRequest,
  EquipmentRateCard,
  ItemResponse,
  LaborCategory,
  ListResponse,
  Material,
  MaterialCategory,
  MaterialPrice,
  MaterialSummary,
  RecordMaterialPriceRequest,
  SaveEquipmentRateCardRequest,
  SaveLaborCategoryRequest,
  SaveMaterialCategoryRequest,
  SaveWorkCategoryRequest,
  SaveWorkItemTemplateRequest,
  Supplier,
  SupplierMaterialInput,
  SupplierSummary,
  UpdateMaterialRequest,
  UpdateSupplierRequest,
  WorkCategory,
  WorkItemTemplate,
  WorkItemTemplateSummary,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

export type SupplierMaterialRow = MaterialSummary & { lastPrice: string | null };

/** Suppliers, material catalogue and norm library (Phase 3b). */
@Injectable({ providedIn: 'root' })
export class CatalogApi {
  private readonly http = inject(HttpClient);

  private item<T>(request: Observable<ItemResponse<T>>): Observable<T> {
    return request.pipe(map((r) => r.data));
  }

  private all<T>(path: string): Observable<T[]> {
    return this.http.get<ListResponse<T>>(apiUrl(path)).pipe(map((r) => r.data));
  }

  // Suppliers
  suppliers(query: ListQuery): Observable<ListResponse<SupplierSummary>> {
    return this.http.get<ListResponse<SupplierSummary>>(apiUrl('suppliers'), {
      params: toHttpParams(query),
    });
  }
  searchSuppliers(term: string): Observable<SupplierSummary[]> {
    return this.http
      .get<ListResponse<SupplierSummary>>(apiUrl('suppliers'), {
        params: { search: term, pageSize: 20, active: 'true' },
      })
      .pipe(map((r) => r.data));
  }
  supplier(id: string): Observable<Supplier> {
    return this.item(this.http.get<ItemResponse<Supplier>>(apiUrl(`suppliers/${id}`)));
  }
  supplierMaterials(id: string): Observable<SupplierMaterialRow[]> {
    return this.all<SupplierMaterialRow>(`suppliers/${id}/materials`);
  }
  createSupplier(body: CreateSupplierRequest): Observable<Supplier> {
    return this.item(this.http.post<ItemResponse<Supplier>>(apiUrl('suppliers'), body));
  }
  updateSupplier(id: string, body: UpdateSupplierRequest): Observable<Supplier> {
    return this.item(this.http.patch<ItemResponse<Supplier>>(apiUrl(`suppliers/${id}`), body));
  }
  removeSupplier(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`suppliers/${id}`));
  }

  // Material categories
  materialCategories(): Observable<MaterialCategory[]> {
    return this.all<MaterialCategory>('material-categories');
  }
  saveMaterialCategory(
    id: string | null,
    body: SaveMaterialCategoryRequest,
  ): Observable<MaterialCategory> {
    return this.item(
      id
        ? this.http.patch<ItemResponse<MaterialCategory>>(apiUrl(`material-categories/${id}`), body)
        : this.http.post<ItemResponse<MaterialCategory>>(apiUrl('material-categories'), body),
    );
  }
  removeMaterialCategory(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`material-categories/${id}`));
  }

  // Materials
  materials(query: ListQuery): Observable<ListResponse<MaterialSummary>> {
    return this.http.get<ListResponse<MaterialSummary>>(apiUrl('materials'), {
      params: toHttpParams(query),
    });
  }
  searchMaterials(term: string): Observable<MaterialSummary[]> {
    return this.http
      .get<ListResponse<MaterialSummary>>(apiUrl('materials'), {
        params: { search: term, pageSize: 20, active: 'true' },
      })
      .pipe(map((r) => r.data));
  }
  material(id: string): Observable<Material> {
    return this.item(this.http.get<ItemResponse<Material>>(apiUrl(`materials/${id}`)));
  }
  createMaterial(body: CreateMaterialRequest): Observable<Material> {
    return this.item(this.http.post<ItemResponse<Material>>(apiUrl('materials'), body));
  }
  updateMaterial(id: string, body: UpdateMaterialRequest): Observable<Material> {
    return this.item(this.http.patch<ItemResponse<Material>>(apiUrl(`materials/${id}`), body));
  }
  materialPrices(id: string): Observable<MaterialPrice[]> {
    return this.all<MaterialPrice>(`materials/${id}/prices`);
  }
  recordPrice(id: string, body: RecordMaterialPriceRequest): Observable<Material> {
    return this.item(
      this.http.post<ItemResponse<Material>>(apiUrl(`materials/${id}/prices`), body),
    );
  }
  saveSupplierLink(id: string, body: SupplierMaterialInput): Observable<Material> {
    const { supplierId, ...rest } = body;
    return this.item(
      this.http.put<ItemResponse<Material>>(
        apiUrl(`materials/${id}/suppliers/${supplierId}`),
        rest,
      ),
    );
  }
  removeSupplierLink(id: string, supplierId: string): Observable<Material> {
    return this.item(
      this.http.delete<ItemResponse<Material>>(apiUrl(`materials/${id}/suppliers/${supplierId}`)),
    );
  }

  // Labor, equipment, work categories
  laborCategories(): Observable<LaborCategory[]> {
    return this.all<LaborCategory>('labor-categories');
  }
  saveLaborCategory(id: string | null, body: SaveLaborCategoryRequest): Observable<LaborCategory> {
    return this.item(
      id
        ? this.http.patch<ItemResponse<LaborCategory>>(apiUrl(`labor-categories/${id}`), body)
        : this.http.post<ItemResponse<LaborCategory>>(apiUrl('labor-categories'), body),
    );
  }
  addLaborRate(id: string, body: AddLaborRateRequest): Observable<LaborCategory> {
    return this.item(
      this.http.post<ItemResponse<LaborCategory>>(apiUrl(`labor-categories/${id}/rates`), body),
    );
  }
  removeLaborRate(id: string, rateId: string): Observable<LaborCategory> {
    return this.item(
      this.http.delete<ItemResponse<LaborCategory>>(
        apiUrl(`labor-categories/${id}/rates/${rateId}`),
      ),
    );
  }
  rateCards(): Observable<EquipmentRateCard[]> {
    return this.all<EquipmentRateCard>('equipment-rate-cards');
  }
  saveRateCard(
    id: string | null,
    body: SaveEquipmentRateCardRequest,
  ): Observable<EquipmentRateCard> {
    return this.item(
      id
        ? this.http.patch<ItemResponse<EquipmentRateCard>>(
            apiUrl(`equipment-rate-cards/${id}`),
            body,
          )
        : this.http.post<ItemResponse<EquipmentRateCard>>(apiUrl('equipment-rate-cards'), body),
    );
  }
  workCategories(): Observable<WorkCategory[]> {
    return this.all<WorkCategory>('work-categories');
  }
  saveWorkCategory(id: string | null, body: SaveWorkCategoryRequest): Observable<WorkCategory> {
    return this.item(
      id
        ? this.http.patch<ItemResponse<WorkCategory>>(apiUrl(`work-categories/${id}`), body)
        : this.http.post<ItemResponse<WorkCategory>>(apiUrl('work-categories'), body),
    );
  }
  removeWorkCategory(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`work-categories/${id}`));
  }

  // Norm library
  templates(query: ListQuery): Observable<ListResponse<WorkItemTemplateSummary>> {
    return this.http.get<ListResponse<WorkItemTemplateSummary>>(apiUrl('work-item-templates'), {
      params: toHttpParams(query),
    });
  }
  template(id: string): Observable<WorkItemTemplate> {
    return this.item(
      this.http.get<ItemResponse<WorkItemTemplate>>(apiUrl(`work-item-templates/${id}`)),
    );
  }
  saveTemplate(id: string | null, body: SaveWorkItemTemplateRequest): Observable<WorkItemTemplate> {
    return this.item(
      id
        ? this.http.patch<ItemResponse<WorkItemTemplate>>(apiUrl(`work-item-templates/${id}`), body)
        : this.http.post<ItemResponse<WorkItemTemplate>>(apiUrl('work-item-templates'), body),
    );
  }
  removeTemplate(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`work-item-templates/${id}`));
  }
}
