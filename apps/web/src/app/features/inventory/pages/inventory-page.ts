import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import {
  MOVEMENT_TYPES,
  type MaterialReservation,
  type MovementBatch,
  type MovementType,
  type ReservationStatus,
  type StockRow,
  type Warehouse,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { InventoryApi } from '../data-access/inventory.api';
import {
  MOVEMENT_TYPE_LABELS,
  RESERVATION_STATUS_COLORS,
  RESERVATION_STATUS_LABELS,
} from '../ui/inventory-labels';
import { MovementDialog, type MovementDialogData, type MovementMode } from '../ui/movement-dialog';
import { WarehouseDialog } from '../ui/warehouse-dialog';

const TABS = ['stock', 'movements', 'reservations', 'warehouses'] as const;
type Tab = (typeof TABS)[number];

/** Készlet: stock by warehouse, the movement ledger, reservations and warehouses. */
@Component({
  selector: 'bf-inventory-page',
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatTableModule,
    MatTabsModule,
    PageHeader,
    StatusChip,
    MoneyPipe,
    DecimalPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './inventory-page.html',
  styleUrls: ['../../../shared/ui/list-page.scss', './inventory-page.scss'],
})
export class InventoryPage {
  private readonly api = inject(InventoryApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly grants = inject(Store).selectSignal(selectPermissions);

  protected readonly list = injectUrlListState([
    'tab',
    'search',
    'warehouseId',
    'belowMinimum',
    'type',
    'status',
  ]);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly movementTypes = MOVEMENT_TYPES;
  protected readonly typeLabels = MOVEMENT_TYPE_LABELS;
  protected readonly reservationLabels = RESERVATION_STATUS_LABELS;
  protected readonly reservationColors = RESERVATION_STATUS_COLORS;

  protected readonly can = computed(() => {
    const g = this.grants();
    return {
      move: hasPermission(g, 'inventory.stock-movement'),
      adjust: hasPermission(g, 'inventory.adjust'),
      manage: hasPermission(g, 'inventory.manage'),
      costs: hasPermission(g, 'finance.read') || hasPermission(g, 'inventory.manage'),
    };
  });

  protected readonly tab = computed<Tab>(() => {
    const t = this.list.query().filters['tab'] as Tab | undefined;
    return t && TABS.includes(t) ? t : 'stock';
  });
  protected readonly tabIndex = computed(() => TABS.indexOf(this.tab()));

  protected readonly warehouses = rxResource({ stream: () => this.api.warehouses() });

  private readonly filtersFor = (keys: string[]) => {
    const q = this.list.query();
    return {
      ...q,
      filters: Object.fromEntries(keys.map((k) => [k, q.filters[k] ?? ''])),
    };
  };

  protected readonly stock = rxResource({
    params: () =>
      this.tab() === 'stock' ? this.filtersFor(['search', 'warehouseId', 'belowMinimum']) : null,
    stream: ({ params }) => (params ? this.api.stock(params) : of(null)),
  });
  protected readonly movements = rxResource({
    params: () => (this.tab() === 'movements' ? this.filtersFor(['warehouseId', 'type']) : null),
    stream: ({ params }) => (params ? this.api.movements(params) : of(null)),
  });
  protected readonly reservations = rxResource({
    params: () => (this.tab() === 'reservations' ? this.filtersFor(['status']) : null),
    stream: ({ params }) => (params ? this.api.reservations(params) : of(null)),
  });

  protected readonly stockColumns = computed(() =>
    this.can().costs
      ? ['material', 'warehouse', 'onHand', 'reserved', 'available', 'avg', 'value']
      : ['material', 'warehouse', 'onHand', 'reserved', 'available'],
  );
  protected readonly movementColumns = computed(() =>
    this.can().costs
      ? ['date', 'type', 'material', 'warehouse', 'qty', 'cost', 'ref']
      : ['date', 'type', 'material', 'warehouse', 'qty', 'ref'],
  );
  protected readonly reservationColumns = [
    'project',
    'material',
    'warehouse',
    'qty',
    'status',
    'actions',
  ];
  protected readonly warehouseColumns = ['code', 'name', 'address', 'flags'];

  protected readonly current = computed(() => {
    switch (this.tab()) {
      case 'stock':
        return this.stock;
      case 'movements':
        return this.movements;
      case 'reservations':
        return this.reservations;
      default:
        return null;
    }
  });
  protected readonly total = computed(() => this.current()?.value()?.meta.total ?? 0);
  protected readonly loading = computed(
    () => !!this.current()?.isLoading() || this.warehouses.isLoading(),
  );
  protected readonly error = computed(() => {
    const e = this.current()?.error() ?? this.warehouses.error();
    return e ? generalErrorMessage(e) : null;
  });

  protected selectTab(index: number): void {
    const tab = TABS[index] ?? 'stock';
    this.list.update({ filters: { tab: tab === 'stock' ? '' : tab } });
  }

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected typeName(t: MovementType): string {
    return this.typeLabels[t];
  }

  protected statusName(s: ReservationStatus): string {
    return this.reservationLabels[s];
  }

  protected statusColor(s: ReservationStatus): string {
    return this.reservationColors[s];
  }

  protected record(mode: MovementMode, row?: StockRow): void {
    const data: MovementDialogData = {
      mode,
      warehouseId: row?.warehouse.id ?? (this.list.query().filters['warehouseId'] || undefined),
      lines: row ? [{ material: row.material }] : undefined,
    };
    this.dialog
      .open<MovementDialog, MovementDialogData, MovementBatch>(MovementDialog, {
        data,
        width: '820px',
        maxWidth: '96vw',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((batch) => {
        if (!batch) return;
        const no = batch.movements[0]?.movementNo.split('/')[0] ?? '';
        this.snackBar.open($localize`Rögzítve: ${no}`, undefined, { duration: 3000 });
        this.reload();
      });
  }

  protected release(r: MaterialReservation): void {
    confirmAction(this.dialog, {
      title: $localize`Foglalás feloldása`,
      message: $localize`A még ki nem adott mennyiség újra szabad készlet lesz.`,
      confirm: $localize`Feloldás`,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.release(r.id, r.version).subscribe({
        next: () => this.reservations.reload(),
        error: (e: unknown) =>
          this.snackBar.open(generalErrorMessage(e), undefined, { duration: 5000 }),
      });
    });
  }

  protected editWarehouse(w?: Warehouse): void {
    this.dialog
      .open<WarehouseDialog, Warehouse | null, Warehouse>(WarehouseDialog, {
        data: w ?? null,
        width: '560px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) this.warehouses.reload();
      });
  }

  private reload(): void {
    this.stock.reload();
    this.movements.reload();
    this.reservations.reload();
  }
}
