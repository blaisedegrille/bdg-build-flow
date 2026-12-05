import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import {
  WORK_REPORT_STATUSES,
  hasPermission,
  type WorkReportStatus,
  type WorkReportSummary,
} from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { WorkReportsApi } from '../data-access/work-reports.api';
import { WORK_REPORT_STATUS_COLORS, WORK_REPORT_STATUS_LABELS } from '../ui/work-report-labels';

/** Munkalapok: daily work reports; reports waiting for approval come first. */
@Component({
  selector: 'bf-work-reports-page',
  imports: [
    DatePipe,
    DecimalPipe,
    MoneyPipe,
    PageHeader,
    RouterLink,
    StatusChip,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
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
      title="Munkalapok"
      i18n-subtitle
      subtitle="Ki, mikor, melyik projekten mennyit dolgozott; jóváhagyás után projektköltség lesz belőle."
    >
      @if (canCreate()) {
        <a mat-flat-button routerLink="/work-reports/new">
          <mat-icon svgIcon="add" />
          <ng-container i18n>Új munkalap</ng-container>
        </a>
      }
    </bf-page-header>

    <div class="toolbar">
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
      @if (seesOthers()) {
        <mat-slide-toggle
          [checked]="list.query().filters['mine'] === 'true'"
          (change)="setFilter('mine', $event.checked ? 'true' : '')"
          i18n
          >Csak a sajátjaim</mat-slide-toggle
        >
      }
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <div class="table-card">
      @if (reports.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <div class="table-scroll">
        <table mat-table [dataSource]="rows()">
          <ng-container matColumnDef="date">
            <th mat-header-cell *matHeaderCellDef i18n>Nap</th>
            <td mat-cell *matCellDef="let r" class="nowrap">
              <strong>{{ r.reportDate | date: 'yyyy. MM. dd.' }}</strong>
              <div class="secondary">{{ r.reportNo }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="project">
            <th mat-header-cell *matHeaderCellDef i18n>Projekt</th>
            <td mat-cell *matCellDef="let r">
              <span class="nowrap">{{ r.project.projectNo }}</span>
              <span class="secondary pname">{{ r.project.name }}</span>
              @if (r.phase) {
                <div class="secondary">{{ r.phase.name }}</div>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef i18n>Állapot</th>
            <td mat-cell *matCellDef="let r">
              <bf-status-chip [name]="statusName(r.status)" [color]="statusColor(r.status)" />
            </td>
          </ng-container>
          <ng-container matColumnDef="hours">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Óra</th>
            <td mat-cell *matCellDef="let r" class="num nowrap">
              {{ r.totalHours | bfDecimal: 2 : true }}
              <div class="secondary" i18n>{{ r.people }} fő</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="author">
            <th mat-header-cell *matHeaderCellDef i18n>Rögzítette</th>
            <td mat-cell *matCellDef="let r">{{ r.createdBy?.fullName }}</td>
          </ng-container>
          <ng-container matColumnDef="cost">
            <th mat-header-cell *matHeaderCellDef class="num" i18n>Költség</th>
            <td mat-cell *matCellDef="let r" class="num nowrap">
              {{ r.postedCost ? (r.postedCost | bfMoney) : '' }}
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns()"></tr>
          <tr
            mat-row
            *matRowDef="let row; columns: columns()"
            class="clickable"
            tabindex="0"
            (click)="open(row)"
            (keydown.enter)="open(row)"
          ></tr>
          <tr class="mat-row" *matNoDataRow>
            <td class="empty" [attr.colspan]="columns().length" i18n>Nincs munkalap.</td>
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
      width: 220px;
    }
    .nowrap {
      white-space: nowrap;
    }
    .num {
      text-align: right;
    }
    @media (max-width: 959.98px) {
      .mat-column-author,
      .mat-column-cost {
        display: none;
      }
    }
    @media (max-width: 599.98px) {
      .mat-column-hours,
      .pname {
        display: none;
      }
    }
  `,
})
export class WorkReportsPage {
  private readonly api = inject(WorkReportsApi);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly list = injectUrlListState(['status', 'mine']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly statuses = WORK_REPORT_STATUSES;
  protected readonly statusLabels = WORK_REPORT_STATUS_LABELS;

  protected readonly canCreate = computed(() =>
    hasPermission(this.grants(), 'work-reports.create'),
  );
  protected readonly seesOthers = computed(() => this.grants()['work-reports.read'] === 'all');
  private readonly seesCosts = computed(
    () =>
      hasPermission(this.grants(), 'finance.read') ||
      hasPermission(this.grants(), 'work-reports.approve'),
  );
  protected readonly columns = computed(() => [
    'date',
    'project',
    'status',
    'hours',
    'author',
    ...(this.seesCosts() ? ['cost'] : []),
  ]);

  protected readonly reports = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.reports.value()?.data ?? []);
  protected readonly total = computed(() => this.reports.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const e = this.reports.error();
    return e ? generalErrorMessage(e) : null;
  });

  protected statusName(s: WorkReportStatus): string {
    return WORK_REPORT_STATUS_LABELS[s];
  }

  protected statusColor(s: WorkReportStatus): string {
    return WORK_REPORT_STATUS_COLORS[s];
  }

  protected setFilter(key: string, value: string): void {
    this.list.update({ filters: { [key]: value } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected open(r: WorkReportSummary): void {
    void this.router.navigate(['/work-reports', r.id]);
  }
}
