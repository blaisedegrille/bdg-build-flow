import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { type CostEntry, hasPermission } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { generalErrorMessage } from '../../../core/api/problem';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { InventoryApi } from '../data-access/inventory.api';
import { CostEntryDialog, type CostEntryDialogData } from './cost-entry-dialog';
import { COST_CATEGORY_LABELS, COST_SOURCE_LABELS } from './inventory-labels';
import { ReverseCostDialog, type ReverseCostData } from './reverse-cost-dialog';

const PAGE = 20;

/** The project's cost ledger: every posted cost, newest first, with manual corrections. */
@Component({
  selector: 'bf-project-cost-entries',
  imports: [DatePipe, MatButtonModule, MatIconModule, MatProgressBarModule, MoneyPipe, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card">
      <h2>
        <ng-container i18n>Költségtételek</ng-container>
        @if (canManage()) {
          <button mat-button (click)="add()" i18n>+ Kézi tétel</button>
        }
      </h2>
      @if (entries.isLoading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      @if (error()) {
        <p class="alert" role="alert">{{ error() }}</p>
      }
      @if (rows().length === 0 && !entries.isLoading()) {
        <p class="empty" i18n>
          Még nincs költség. Az anyagkiadás, a munkalap és a költségszámla könyvel ide.
        </p>
      } @else {
        <div class="table-scroll">
          <table class="lines">
            <thead>
              <tr>
                <th i18n>Dátum</th>
                <th i18n>Tétel</th>
                <th class="hide-sm" i18n>Kategória</th>
                <th class="num" i18n>Nettó</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (e of rows(); track e.id) {
                <tr [class.reversed]="e.reversed">
                  <td class="nowrap">{{ e.costDate | date: 'yyyy. MM. dd.' }}</td>
                  <td>
                    {{ e.description }}
                    <span class="secondary block">
                      {{ sourceLabels[e.sourceType] }}
                      @if (e.quantity && e.unitCode) {
                        · {{ e.quantity | bfDecimal: 4 : true }} {{ e.unitCode }}
                      }
                      @if (e.phase) {
                        · {{ e.phase.name }}
                      }
                      @if (e.reversed) {
                        · <ng-container i18n>sztornózva</ng-container>
                      }
                    </span>
                  </td>
                  <td class="hide-sm">{{ categoryLabels[e.category] }}</td>
                  <td class="num nowrap" [class.neg]="e.amountNet.startsWith('-')">
                    {{ e.amountNet | bfMoney }}
                  </td>
                  <td class="num">
                    @if (
                      canManage() &&
                      e.sourceType === 'manual_adjustment' &&
                      !e.reversed &&
                      !e.reversalOfId
                    ) {
                      <button
                        mat-icon-button
                        (click)="reverse(e)"
                        i18n-aria-label
                        aria-label="Sztornó"
                      >
                        <mat-icon svgIcon="undo" />
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (total() > rows().length && limit() < maxLimit) {
          <button mat-button class="more" (click)="more()" i18n>További tételek</button>
        }
      }
    </section>
  `,
  styleUrls: ['../../../shared/ui/detail-page.scss'],
  styles: `
    .table-scroll {
      overflow-x: auto;
    }
    table.lines {
      width: 100%;
      border-collapse: collapse;
      th,
      td {
        padding: 6px;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
        text-align: left;
        vertical-align: top;
      }
      th {
        color: var(--mat-sys-on-surface-variant);
        font: var(--mat-sys-label-medium);
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      td.num button {
        margin: -8px 0;
      }
    }
    tr.reversed td {
      color: var(--mat-sys-on-surface-variant);
    }
    .neg {
      color: var(--mat-sys-error);
    }
    .nowrap {
      white-space: nowrap;
    }
    .block {
      display: block;
    }
    .empty {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .more {
      margin-top: 8px;
    }
    @media (max-width: 599.98px) {
      .hide-sm {
        display: none;
      }
    }
  `,
})
export class ProjectCostEntries {
  readonly projectId = input.required<string>();
  readonly phases = input<{ id: string; name: string }[]>([]);
  /** Emitted after a manual entry or a reversal, so totals can be reloaded. */
  readonly changed = output<void>();

  private readonly api = inject(InventoryApi);
  private readonly dialog = inject(MatDialog);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly categoryLabels = COST_CATEGORY_LABELS;
  protected readonly sourceLabels = COST_SOURCE_LABELS;
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'finance.manage'));

  protected readonly limit = signal(PAGE);
  /** The API's largest page. */
  protected readonly maxLimit = 100;
  protected readonly entries = rxResource({
    params: () => ({ id: this.projectId(), pageSize: this.limit() }),
    stream: ({ params }) =>
      this.api.costEntries(params.id, { page: 1, pageSize: params.pageSize, filters: {} }),
  });
  protected readonly rows = computed(() => this.entries.value()?.data ?? []);
  protected readonly total = computed(() => this.entries.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const e = this.entries.error();
    return e ? generalErrorMessage(e) : null;
  });

  /** Reloads the list, e.g. after a stock movement elsewhere on the page. */
  reload(): void {
    this.entries.reload();
  }

  protected more(): void {
    this.limit.set(Math.min(this.limit() + PAGE, this.maxLimit));
  }

  protected add(): void {
    this.dialog
      .open<CostEntryDialog, CostEntryDialogData, CostEntry>(CostEntryDialog, {
        data: { projectId: this.projectId(), phases: this.phases() },
        width: '600px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((e) => this.after(e));
  }

  protected reverse(entry: CostEntry): void {
    this.dialog
      .open<ReverseCostDialog, ReverseCostData, CostEntry>(ReverseCostDialog, {
        data: { projectId: this.projectId(), entry },
        width: '480px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((e) => this.after(e));
  }

  private after(e: CostEntry | undefined): void {
    if (!e) return;
    this.entries.reload();
    this.changed.emit();
  }
}
