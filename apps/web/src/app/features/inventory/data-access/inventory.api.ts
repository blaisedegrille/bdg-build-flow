import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AdjustmentRequest,
  CostEntry,
  CreateReservationRequest,
  InventoryMovement,
  IssueRequest,
  ItemResponse,
  ListResponse,
  ManualCostRequest,
  MaterialReservation,
  MovementBatch,
  ReceiptRequest,
  ReturnRequest,
  SaveWarehouseRequest,
  StockRow,
  TransferRequest,
  UpdateWarehouseRequest,
  Warehouse,
} from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

const data = <T>(r: ItemResponse<T>): T => r.data;

/** Warehouses, stock, movements, reservations and the project cost ledger. */
@Injectable({ providedIn: 'root' })
export class InventoryApi {
  private readonly http = inject(HttpClient);

  warehouses(): Observable<Warehouse[]> {
    return this.http.get<ListResponse<Warehouse>>(apiUrl('warehouses')).pipe(map((r) => r.data));
  }

  createWarehouse(body: SaveWarehouseRequest): Observable<Warehouse> {
    return this.http.post<ItemResponse<Warehouse>>(apiUrl('warehouses'), body).pipe(map(data));
  }

  updateWarehouse(id: string, body: UpdateWarehouseRequest): Observable<Warehouse> {
    return this.http
      .patch<ItemResponse<Warehouse>>(apiUrl(`warehouses/${id}`), body)
      .pipe(map(data));
  }

  removeWarehouse(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`warehouses/${id}`));
  }

  stock(query: ListQuery): Observable<ListResponse<StockRow>> {
    return this.http.get<ListResponse<StockRow>>(apiUrl('inventory/stock'), {
      params: toHttpParams(query),
    });
  }

  movements(query: ListQuery): Observable<ListResponse<InventoryMovement>> {
    return this.http.get<ListResponse<InventoryMovement>>(apiUrl('inventory/movements'), {
      params: toHttpParams(query),
    });
  }

  receipt(body: ReceiptRequest): Observable<MovementBatch> {
    return this.post('inventory/receipts', body);
  }

  issue(body: IssueRequest): Observable<MovementBatch> {
    return this.post('inventory/issues', body);
  }

  returnFromProject(body: ReturnRequest): Observable<MovementBatch> {
    return this.post('inventory/returns', body);
  }

  transfer(body: TransferRequest): Observable<MovementBatch> {
    return this.post('inventory/transfers', body);
  }

  adjust(body: AdjustmentRequest): Observable<MovementBatch> {
    return this.post('inventory/adjustments', body);
  }

  reservations(query: ListQuery): Observable<ListResponse<MaterialReservation>> {
    return this.http.get<ListResponse<MaterialReservation>>(apiUrl('inventory/reservations'), {
      params: toHttpParams(query),
    });
  }

  reserve(body: CreateReservationRequest): Observable<MaterialReservation> {
    return this.http
      .post<ItemResponse<MaterialReservation>>(apiUrl('inventory/reservations'), body)
      .pipe(map(data));
  }

  release(id: string, version: number): Observable<MaterialReservation> {
    return this.http
      .post<ItemResponse<MaterialReservation>>(apiUrl(`inventory/reservations/${id}/release`), {
        version,
      })
      .pipe(map(data));
  }

  costEntries(projectId: string, query: ListQuery): Observable<ListResponse<CostEntry>> {
    return this.http.get<ListResponse<CostEntry>>(apiUrl(`projects/${projectId}/cost-entries`), {
      params: toHttpParams(query),
    });
  }

  manualCost(projectId: string, body: ManualCostRequest): Observable<CostEntry> {
    return this.http
      .post<ItemResponse<CostEntry>>(apiUrl(`projects/${projectId}/cost-entries`), body)
      .pipe(map(data));
  }

  reverseCost(projectId: string, entryId: string, reason: string): Observable<CostEntry> {
    return this.http
      .post<ItemResponse<CostEntry>>(
        apiUrl(`projects/${projectId}/cost-entries/${entryId}/reverse`),
        { reason },
      )
      .pipe(map(data));
  }

  private post(path: string, body: object): Observable<MovementBatch> {
    return this.http.post<ItemResponse<MovementBatch>>(apiUrl(path), body).pipe(map(data));
  }
}
