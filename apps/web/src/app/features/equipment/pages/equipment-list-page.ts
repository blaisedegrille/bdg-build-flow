import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableModule } from '@angular/material/table';
import { Router } from '@angular/router';
import {
  EQUIPMENT_STATUSES,
  type EquipmentDetail,
  type EquipmentStatus,
  type EquipmentSummary,
} from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { treeOptions } from '../../catalog/ui/tree-options';
import { EquipmentApi } from '../data-access/equipment.api';
import { EquipmentCategoriesDialog } from '../ui/equipment-categories-dialog';
import { EquipmentDialog } from '../ui/equipment-dialog';
import { EQUIPMENT_STATUS_COLORS, EQUIPMENT_STATUS_LABELS } from '../ui/equipment-labels';

/** Eszközök: the equipment register with status, whereabouts and maintenance due dates. */
@Component({
  selector: 'bf-equipment-list-page',
  imports: [
    DatePipe,
    FormsModule,
    PageHeader,
    StatusChip,
    HasPermissionDirective,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatTableModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bf-page-header
      i18n-title
      title="Eszközök"
      i18n-subtitle
      subtitle="Gépek és szerszámok: hol vannak, kinél, mikor esedékes a karbantartásuk."
    >
      <button
        mat-stroked-button
        *bfHasPermission="'equipment.manage'"
        (click)="manageCategories()"
        i18n
      >
        Kategóriák
      </button>
      <button mat-flat-button *bfHasPermission="'equipment.manage'" (click)="create()">
        <mat-icon svgIcon="add" />
        <ng-container i18n>Új eszköz</ng-container>
      </button>
    </bf-page-header>

    <div class="toolbar">
      <mat-form-field class="search" subscriptSizing="dynamic">
        <mat-icon matPrefix svgIcon="search" />
        <mat-label i18n>Név, azonosító, gyári szám</mat-label>
        <input
          matInput
          type="search"
          [ngModel]="list.query().filters['search'] ?? ''"
          (keyup.enter)="setFilter('search', searchInput.value.trim())"
          (search)="setFilter('search', searchInput.value.trim())"
          #searchInput
        />
      </mat-form-field>
      <mat-form-field class="filter" subscriptSizing="dynamic">
        <mat-label i18n>Kategória</mat-label>
        <mat-select
          [value]="list.query().filters['categoryId'] ?? ''"
          (valueChange)="setFilter('categoryId', $event)"
        >
          <mat-option value="" i18n>Mind</mat-option>
          @for (o of categoryOptions(); track o.node.id) {
            <mat-option [value]="o.node.id">{{ o.path }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field class="filter" subscriptSizing="dynamic">
        <mat-label i18n>Állapot</mat-label>
        <mat-select
          [value]="list.query().filters['status'] ?? ''"
          (valueChange)="setFilter('status', $event)"
        >
          <mat-option value="" i18n>Mind</mat-option>
          @for (s of statuses; track s) {
            <mat-option [value]="s">{{ statusLabels[s] }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-slide-toggle
        [checked]="list.query().filters['maintenanceDue'] === 'true'"
        (change)="setFilter('maintenanceDue', $event.checked ? 'true' : '')"
        i18n
        >Karbantartás esedékes</mat-slide-toggle
      >
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (equipment.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef i18n>Eszköz</th>
            <td mat-cell *matCellDef="let e">
              <strong>{{ e.name }}</strong>
              <div class="secondary">
                {{ e.internalCode }}
                @if (e.manufacturer || e.model) {
                  · {{ e.manufacturer }} {{ e.model }}
                }
              </div>
            </td>
          </ng-container>
          <ng-container matColumnDef="category">
            <th mat-header-cell *matHeaderCellDef i18n>Kategória</th>
            <td mat-cell *matCellDef="let e">{{ e.category?.name }}</td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef i18n>Állapot</th>
            <td mat-cell *matCellDef="let e">
              <bf-status-chip [name]="statusName(e.status)" [color]="statusColor(e.status)" />
              @if (e.openServiceCount > 0) {
                <div class="secondary warn" i18n>
                  {{ e.openServiceCount }} nyitott szervizesemény
                </div>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="where">
            <th mat-header-cell *matHeaderCellDef i18n>Hol van</th>
            <td mat-cell *matCellDef="let e">
              @if (e.currentAssignment; as a) {
                @if (a.project) {
                  {{ a.project.projectNo }} <span class="secondary">{{ a.project.name }}</span>
                }
                @if (a.employee) {
                  <div [class.secondary]="a.project">{{ a.employee.fullName }}</div>
                }
                @if (a.expectedReturnAt) {
                  <div class="secondary" [class.warn]="a.overdue">
                    <ng-container i18n>vissza:</ng-container>
                    {{ a.expectedReturnAt | date: 'yyyy. MM. dd.' }}
                  </div>
                }
              } @else {
                <span class="secondary" i18n>Telephelyen</span>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="maintenance">
            <th mat-header-cell *matHeaderCellDef i18n>Karbantartás</th>
            <td mat-cell *matCellDef="let e" class="nowrap" [class.warn]="e.maintenanceDue">
              {{ e.nextMaintenanceAt | date: 'yyyy. MM. dd.' }}
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr
            mat-row
            *matRowDef="let row; columns: columns"
            class="clickable"
            tabindex="0"
            [class.inactive]="row.status === 'retired' || row.status === 'lost'"
            (click)="open(row)"
            (keydown.enter)="open(row)"
          ></tr>
          <tr class="mat-row" *matNoDataRow>
            <td class="empty" [attr.colspan]="columns.length" i18n>
              Nincs a szűrésnek megfelelő eszköz.
            </td>
          </tr>
        </table>
      </div>
      <mat-paginator
        [length]="total()"
        [pageIndex]="list.query().page - 1"
        [pageSize]="list.query().pageSize"
        [pageSizeOptions]="pageSizes"
        (page)="onPage($event)"
      />
    </div>
  `,
  styleUrl: '../../../shared/ui/list-page.scss',
  styles: `
    .filter {
      width: 200px;
    }
    .warn {
      color: var(--mat-sys-error);
    }
    .nowrap {
      white-space: nowrap;
    }
    tr.inactive {
      opacity: 0.6;
    }
    @media (max-width: 959.98px) {
      .mat-column-category,
      .mat-column-maintenance {
        display: none;
      }
    }
    @media (max-width: 599.98px) {
      .mat-column-where {
        display: none;
      }
    }
  `,
})
export class EquipmentListPage {
  private readonly api = inject(EquipmentApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly list = injectUrlListState([
    'search',
    'categoryId',
    'status',
    'maintenanceDue',
  ]);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = ['name', 'category', 'status', 'where', 'maintenance'];
  protected readonly statuses = EQUIPMENT_STATUSES;
  protected readonly statusLabels = EQUIPMENT_STATUS_LABELS;

  protected readonly categories = rxResource({ stream: () => this.api.categories() });
  protected readonly categoryOptions = computed(() => treeOptions(this.categories.value() ?? []));
  protected readonly equipment = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.equipment.value()?.data ?? []);
  protected readonly total = computed(() => this.equipment.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const e = this.equipment.error() ?? this.categories.error();
    return e ? generalErrorMessage(e) : null;
  });

  protected statusName(s: EquipmentStatus): string {
    return EQUIPMENT_STATUS_LABELS[s];
  }

  protected statusColor(s: EquipmentStatus): string {
    return EQUIPMENT_STATUS_COLORS[s];
  }

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(e: EquipmentSummary): void {
    void this.router.navigate(['/equipment', e.id]);
  }

  protected create(): void {
    this.dialog
      .open<EquipmentDialog, null, EquipmentDetail>(EquipmentDialog, {
        data: null,
        width: '720px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((e) => {
        if (e) void this.router.navigate(['/equipment', e.id]);
      });
  }

  protected manageCategories(): void {
    this.dialog
      .open<EquipmentCategoriesDialog, void, boolean>(EquipmentCategoriesDialog, {
        width: '560px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((changed) => {
        if (changed) this.categories.reload();
      });
  }
}
