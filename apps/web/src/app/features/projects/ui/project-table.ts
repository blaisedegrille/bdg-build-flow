import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatTableModule } from '@angular/material/table';
import type { ProjectSummary } from '@buildflow/contracts';
import { PRIORITY_LABELS, label } from '../../../shared/ui/labels';
import { StatusChip } from '../../../shared/ui/status-chip';

/** Project rows, used by the project list, customer page and dashboard. */
@Component({
  selector: 'bf-project-table',
  imports: [DatePipe, MatTableModule, StatusChip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-scroll">
      <table mat-table [dataSource]="rows()">
        <ng-container matColumnDef="name">
          <th mat-header-cell *matHeaderCellDef i18n>Projekt</th>
          <td mat-cell *matCellDef="let p">
            <strong>{{ p.name }}</strong>
            <div class="secondary">{{ p.projectNo }} · {{ p.customer.name }}</div>
          </td>
        </ng-container>
        <ng-container matColumnDef="status">
          <th mat-header-cell *matHeaderCellDef i18n>Státusz</th>
          <td mat-cell *matCellDef="let p">
            <bf-status-chip [name]="p.status.name" [color]="p.status.color" />
            @if (p.priority === 'high' || p.priority === 'urgent') {
              <span class="priority" [class.urgent]="p.priority === 'urgent'">{{
                priority(p.priority)
              }}</span>
            }
          </td>
        </ng-container>
        <ng-container matColumnDef="manager">
          <th mat-header-cell *matHeaderCellDef i18n>Projektvezető</th>
          <td mat-cell *matCellDef="let p">{{ p.manager?.fullName ?? '–' }}</td>
        </ng-container>
        <ng-container matColumnDef="site">
          <th mat-header-cell *matHeaderCellDef i18n>Helyszín</th>
          <td mat-cell *matCellDef="let p">{{ p.siteCity ?? '–' }}</td>
        </ng-container>
        <ng-container matColumnDef="schedule">
          <th mat-header-cell *matHeaderCellDef i18n>Tervezett időszak</th>
          <td mat-cell *matCellDef="let p" class="nowrap">
            @if (p.plannedStart || p.plannedEnd) {
              {{ (p.plannedStart | date: 'yyyy. MM. dd.') ?? '…' }} –
              {{ (p.plannedEnd | date: 'yyyy. MM. dd.') ?? '…' }}
            } @else {
              –
            }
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
    .priority {
      margin-left: 6px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-tertiary);
      text-transform: uppercase;
    }
    .priority.urgent {
      color: var(--mat-sys-error);
    }
    .nowrap {
      white-space: nowrap;
    }
    /* Phones: name and status only; details are one tap away. */
    @media (max-width: 599.98px) {
      .mat-column-manager,
      .mat-column-site,
      .mat-column-schedule {
        display: none;
      }
    }
  `,
})
export class ProjectTable {
  readonly rows = input.required<ProjectSummary[]>();
  readonly columns = input<string[]>(['name', 'status', 'manager', 'site', 'schedule']);
  readonly emptyText = input($localize`Nincs projekt.`);
  readonly open = output<ProjectSummary>();
  protected readonly priority = (p: string): string => label(PRIORITY_LABELS, p);
}
