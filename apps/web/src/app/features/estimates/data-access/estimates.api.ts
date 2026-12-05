import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CostEstimate,
  CostEstimateSummary,
  CreateCostEstimateRequest,
  GenerateQuotationRequest,
  ItemResponse,
  ListResponse,
  MoveRequest,
  Quotation,
  RefreshPricesRequest,
  SaveAdditionsRequest,
  SaveItemRequest,
  SaveSectionRequest,
  UpdateCostEstimateRequest,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

/** Every change answers with the whole recalculated estimate. */
@Injectable({ providedIn: 'root' })
export class EstimatesApi {
  private readonly http = inject(HttpClient);

  private one(request: Observable<ItemResponse<CostEstimate>>): Observable<CostEstimate> {
    return request.pipe(map((r) => r.data));
  }

  list(query: ListQuery): Observable<ListResponse<CostEstimateSummary>> {
    return this.http.get<ListResponse<CostEstimateSummary>>(apiUrl('cost-estimates'), {
      params: toHttpParams(query),
    });
  }

  get(id: string, revisionId?: string): Observable<CostEstimate> {
    return this.one(
      this.http.get<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}`), {
        params: revisionId ? { revisionId } : {},
      }),
    );
  }

  create(body: CreateCostEstimateRequest): Observable<CostEstimate> {
    return this.one(this.http.post<ItemResponse<CostEstimate>>(apiUrl('cost-estimates'), body));
  }

  update(id: string, body: UpdateCostEstimateRequest): Observable<CostEstimate> {
    return this.one(
      this.http.patch<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}`), body),
    );
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`cost-estimates/${id}`));
  }

  addSection(id: string, body: SaveSectionRequest): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}/sections`), body),
    );
  }

  updateSection(id: string, sectionId: string, body: SaveSectionRequest): Observable<CostEstimate> {
    return this.one(
      this.http.patch<ItemResponse<CostEstimate>>(
        apiUrl(`cost-estimates/${id}/sections/${sectionId}`),
        body,
      ),
    );
  }

  removeSection(id: string, sectionId: string, version: number): Observable<CostEstimate> {
    return this.one(
      this.http.delete<ItemResponse<CostEstimate>>(
        apiUrl(`cost-estimates/${id}/sections/${sectionId}`),
        { params: { version } },
      ),
    );
  }

  moveSection(id: string, sectionId: string, body: MoveRequest): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(
        apiUrl(`cost-estimates/${id}/sections/${sectionId}/move`),
        body,
      ),
    );
  }

  addItem(id: string, body: SaveItemRequest): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}/items`), body),
    );
  }

  updateItem(id: string, itemId: string, body: SaveItemRequest): Observable<CostEstimate> {
    return this.one(
      this.http.patch<ItemResponse<CostEstimate>>(
        apiUrl(`cost-estimates/${id}/items/${itemId}`),
        body,
      ),
    );
  }

  removeItem(id: string, itemId: string, version: number): Observable<CostEstimate> {
    return this.one(
      this.http.delete<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}/items/${itemId}`), {
        params: { version },
      }),
    );
  }

  moveItem(id: string, itemId: string, body: MoveRequest): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(
        apiUrl(`cost-estimates/${id}/items/${itemId}/move`),
        body,
      ),
    );
  }

  saveAdditions(id: string, body: SaveAdditionsRequest): Observable<CostEstimate> {
    return this.one(
      this.http.put<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}/additions`), body),
    );
  }

  refreshPrices(id: string, body: RefreshPricesRequest): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(
        apiUrl(`cost-estimates/${id}/refresh-prices`),
        body,
      ),
    );
  }

  finalize(id: string, version: number): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}/finalize`), {
        version,
      }),
    );
  }

  revise(id: string): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}/revise`), {}),
    );
  }

  archive(id: string): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}/archive`), {}),
    );
  }

  duplicate(id: string, revisionId?: string): Observable<CostEstimate> {
    return this.one(
      this.http.post<ItemResponse<CostEstimate>>(apiUrl(`cost-estimates/${id}/duplicate`), null, {
        params: revisionId ? { revisionId } : {},
      }),
    );
  }

  /** W2: a draft quotation from the given (finalized) revision. */
  generateQuotation(
    id: string,
    body: GenerateQuotationRequest,
    revisionId?: string,
  ): Observable<Quotation> {
    return this.http
      .post<ItemResponse<Quotation>>(apiUrl(`cost-estimates/${id}/quotation`), body, {
        params: revisionId ? { revisionId } : {},
      })
      .pipe(map((r) => r.data));
  }

  /** Downloads as blobs, so the access token header is sent. */
  pdf(id: string, variant: 'internal' | 'external', revisionId?: string): Observable<Blob> {
    return this.http.get(apiUrl(`cost-estimates/${id}/pdf`), {
      params: revisionId ? { variant, revisionId } : { variant },
      responseType: 'blob',
    });
  }

  xlsx(id: string, revisionId?: string): Observable<Blob> {
    return this.http.get(apiUrl(`cost-estimates/${id}/xlsx`), {
      params: revisionId ? { revisionId } : {},
      responseType: 'blob',
    });
  }
}
