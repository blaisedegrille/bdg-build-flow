import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatTableModule } from '@angular/material/table';
import type { QuotationSummary } from '@buildflow/contracts';
import { MoneyPipe } from '../../../shared/format/decimal';
import {
  QUOTATION_KIND_LABELS,
  QUOTATION_STATUS_COLORS,
  QUOTATION_STATUS_LABELS,
} from '../../../shared/ui/labels';
import { StatusChip } from '../../../shared/ui/status-chip';

@Component({
  selector: 'bf-quotation-table',
  imports: [DatePipe, MatTableModule, MoneyPipe, StatusChip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-scroll">
      <table mat-table [dataSource]="rows()">
        <ng-container matColumnDef="title">
          <th mat-header-cell *matHeaderCellDef i18n>Ajánlat</th>
          <td mat-cell *matCellDef="let q">
            <strong>{{ q.title }}</strong>
            <div class="secondary">
              {{ q.quotationNo }}
              @if (q.revisionNo > 1) {
                · <ng-container i18n>{{ q.revisionNo }}. változat</ng-container>
              }
              @if (q.kind !== 'original') {
                · {{ kindName(q) }}
              }
            </div>
          </td>
        </ng-container>
        <ng-container matColumnDef="customer">
          <th mat-header-cell *matHeaderCellDef i18n>Ügyfél / projekt</th>
          <td mat-cell *matCellDef="let q">
            {{ q.customer.name }}
            @if (q.project) {
              <div class="secondary">{{ q.project.projectNo }} · {{ q.project.name }}</div>
            }
          </td>
        </ng-container>
        <ng-container matColumnDef="status">
          <th mat-header-cell *matHeaderCellDef i18n>Állapot</th>
          <td mat-cell *matCellDef="let q">
            <bf-status-chip [name]="statusName(q)" [color]="statusColor(q)" />
          </td>
        </ng-container>
        <ng-container matColumnDef="netTotal">
          <th mat-header-cell *matHeaderCellDef class="num" i18n>Nettó</th>
          <td mat-cell *matCellDef="let q" class="num">{{ q.netTotal | bfMoney: q.currency }}</td>
        </ng-container>
        <ng-container matColumnDef="validUntil">
          <th mat-header-cell *matHeaderCellDef i18n>Érvényes</th>
          <td mat-cell *matCellDef="let q" class="nowrap">
            {{ q.validUntil | date: 'yyyy. MM. dd.' }}
          </td>
        </ng-container>
        <tr mat-header-row *matHeaderRowDef="columns()"></tr>
        <tr
          mat-row
          *matRowDef="let row; columns: columns()"
          class="clickable"
          tabindex="0"
          (click)="open.emit(row)"
          (keydown.enter)="open.emit(row)"
        ></tr>
        <tr class="mat-row" *matNoDataRow>
          <td class="empty" [attr.colspan]="columns().length">{{ emptyText() }}</td>
        </tr>
      </table>
    </div>
  `,
  styleUrl: '../../../shared/ui/list-page.scss',
  styles: `
    .nowrap {
      white-space: nowrap;
    }
    @media (max-width: 599.98px) {
      .mat-column-customer,
      .mat-column-validUntil {
        display: none;
      }
    }
  `,
})
export class QuotationTable {
  readonly rows = input.required<QuotationSummary[]>();
  readonly columns = input<string[]>(['title', 'customer', 'status', 'netTotal', 'validUntil']);
  readonly emptyText = input($localize`Nincs ajánlat.`);
  readonly open = output<QuotationSummary>();
  protected statusName(q: QuotationSummary): string {
    return QUOTATION_STATUS_LABELS[q.isExpired ? 'expired' : q.status];
  }

  protected statusColor(q: QuotationSummary): string {
    return QUOTATION_STATUS_COLORS[q.isExpired ? 'expired' : q.status];
  }

  protected kindName(q: QuotationSummary): string {
    return QUOTATION_KIND_LABELS[q.kind];
  }
}
