import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import {
  type BudgetCategory,
  type BudgetSource,
  type CostEstimate,
  type MaterialRequirement,
  type MaterialReservation,
  type MovementBatch,
  type Invoice,
  type InvoiceKind,
  type Project,
  type RequirementCoverage,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { catchError, map, of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { InvoicesApi } from '../../invoices/data-access/invoices.api';
import { InvoiceDialog, type InvoiceDialogData } from '../../invoices/ui/invoice-dialog';
import { INVOICE_KIND_LABELS } from '../../invoices/ui/invoice-labels';
import { invoiceState } from '../../invoices/ui/invoice-state';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { QUOTATION_KIND_LABELS } from '../../../shared/ui/labels';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { EquipmentApi } from '../../equipment/data-access/equipment.api';
import { EstimatesApi } from '../../estimates/data-access/estimates.api';
import { ESTIMATE_STATUS_COLORS, ESTIMATE_STATUS_LABELS } from '../../estimates/ui/estimate-labels';
import { NewEstimateDialog, type NewEstimateData } from '../../estimates/ui/new-estimate-dialog';
import { MovementDialog, type MovementDialogData } from '../../inventory/ui/movement-dialog';
import { ProjectCostEntries } from '../../inventory/ui/project-cost-entries';
import {
  ReservationDialog,
  type ReservationDialogData,
} from '../../inventory/ui/reservation-dialog';
import { ProjectsApi } from '../data-access/projects.api';

export const BUDGET_CATEGORY_LABELS: Record<BudgetCategory, string> = {
  material: $localize`Anyag`,
  labor: $localize`Munkadíj`,
  equipment: $localize`Gép`,
  subcontract: $localize`Alvállalkozó`,
  other: $localize`Egyéb közvetlen`,
  overhead: $localize`Rezsi, kockázat`,
};

/** "12.5000" → "12.5" for an input field. */
const trimZeros = (v: string): string =>
  v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v;

const BUDGET_SOURCE_LABELS: Record<BudgetSource, string> = {
  cost_estimate: $localize`költségvetésből`,
  quotation: $localize`az ajánlat soraiból`,
  manual: $localize`kézi`,
};

/**
 * The "Pénzügy" tab of a project: contract value (W10), the budget baseline and its versions
 * (W4, W8), planned materials and the project's estimates. Each card shows only what the
 * user's role allows; the server sends null for the rest.
 */
@Component({
  selector: 'bf-project-commercials',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatProgressBarModule,
    MatSelectModule,
    MatIconModule,
    MatTooltipModule,
    ProjectCostEntries,
    MoneyPipe,
    DecimalPipe,
    StatusChip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (data.isLoading()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }
    @if (data.value(); as c) {
      <div class="layout">
        <div>
          @if (c.profitability; as pr) {
            <section class="card">
              <h2>
                <ng-container i18n>Eredmény</ng-container>
                @if (!pr.closed) {
                  <span class="secondary" i18n>eddig</span>
                }
              </h2>
              <dl class="result">
                <dt i18n>Szerződéses érték</dt>
                <dd>{{ pr.contractValue ? (pr.contractValue | bfMoney) : '–' }}</dd>
                <dt i18n>Tervezett költség</dt>
                <dd>{{ pr.plannedCost ? (pr.plannedCost | bfMoney) : '–' }}</dd>
                <dt i18n>Tényleges költség</dt>
                <dd>{{ pr.actualCost | bfMoney }}</dd>
                <dt i18n>Várható eredmény</dt>
                <dd [class.over]="pr.estimatedProfit?.startsWith('-')">
                  {{ pr.estimatedProfit ? (pr.estimatedProfit | bfMoney) : '–' }}
                  @if (pr.estimatedMargin) {
                    <span class="secondary">({{ pr.estimatedMargin }}%)</span>
                  }
                </dd>
                <dt i18n>Tényleges eredmény</dt>
                <dd [class.over]="pr.actualProfit?.startsWith('-')">
                  <strong>{{ pr.actualProfit ? (pr.actualProfit | bfMoney) : '–' }}</strong>
                  @if (pr.actualMargin) {
                    <span class="secondary">({{ pr.actualMargin }}%)</span>
                  }
                </dd>
              </dl>
              @if (c.income; as inc) {
                <dl class="result income">
                  <dt i18n>Kiszámlázva (nettó)</dt>
                  <dd>{{ inc.invoicedNet | bfMoney }}</dd>
                  @if (inc.notInvoicedNet) {
                    <dt i18n>Még nem számlázott (nettó)</dt>
                    <dd>{{ inc.notInvoicedNet | bfMoney }}</dd>
                  }
                  <dt i18n>Befizetve (bruttó)</dt>
                  <dd>{{ inc.received | bfMoney }}</dd>
                  <dt i18n>Kintlévőség (bruttó)</dt>
                  <dd>
                    {{ inc.outstanding | bfMoney }}
                    @if (inc.overdueGross !== '0.00') {
                      <span class="over"
                        >(<ng-container i18n>lejárt:</ng-container>
                        {{ inc.overdueGross | bfMoney }})</span
                      >
                    }
                  </dd>
                </dl>
              }
              <p class="secondary note" i18n>
                Nettó összegek. Eredmény = szerződéses érték − költség.
              </p>
            </section>
          }

          @if (canSeeFinance()) {
            <section class="card">
              <h2>
                <ng-container i18n>Számlák</ng-container>
                @if (canManageFinance()) {
                  <button mat-button (click)="recordInvoice()" i18n>+ Számla</button>
                }
              </h2>
              @for (i of invoices.value() ?? []; track i.id) {
                <a class="invoice" [routerLink]="['/invoices', i.id]">
                  <span>
                    <strong>{{ i.invoiceNumber }}</strong>
                    <span class="secondary block">
                      {{ invoiceKind(i.kind) }} · {{ i.issueDate | date: 'yyyy. MM. dd.' }}
                    </span>
                  </span>
                  <span class="num">
                    {{ i.gross | bfMoney }}
                    <bf-status-chip
                      [name]="invoiceStateOf(i).name"
                      [color]="invoiceStateOf(i).color"
                    />
                  </span>
                </a>
              } @empty {
                <p class="empty" i18n>Még nincs rögzített számla.</p>
              }
            </section>
          }

          @if (c.performance; as perf) {
            <section class="card">
              <h2 i18n>Terv és tény</h2>
              @if (perf.rows.length === 0) {
                <p class="empty" i18n>Még nincs költségkeret és könyvelt költség.</p>
              } @else {
                <div class="table-scroll">
                  <table class="lines perf">
                    <thead>
                      <tr>
                        <th i18n>Kategória</th>
                        <th class="num" i18n>Keret</th>
                        <th class="num" i18n>Tény</th>
                        <th class="num" i18n>Maradék</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (r of perf.rows; track r.category) {
                        <tr>
                          <td>{{ categoryLabels[r.category] }}</td>
                          <td class="num nowrap">{{ r.budget | bfMoney }}</td>
                          <td class="num nowrap">{{ r.actual | bfMoney }}</td>
                          <td class="num nowrap" [class.over]="r.remaining.startsWith('-')">
                            {{ r.remaining | bfMoney }}
                          </td>
                        </tr>
                      }
                      <tr class="total">
                        <td i18n>Összesen</td>
                        <td class="num nowrap">{{ perf.budgetTotal | bfMoney }}</td>
                        <td class="num nowrap">{{ perf.actualTotal | bfMoney }}</td>
                        <td class="num nowrap" [class.over]="perf.remaining.startsWith('-')">
                          {{ perf.remaining | bfMoney }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p class="secondary note" i18n>
                  Nettó összegek. A keret az érvényes változat; a tény a könyvelt költségtételek
                  összege.
                </p>
              }
            </section>
          }

          @if (c.budget || c.budgets.length > 0 || canSeeFinance()) {
            <section class="card">
              <h2>
                <ng-container i18n>Költségkeret</ng-container>
                @if (c.budgets.length > 1) {
                  <mat-form-field class="version" subscriptSizing="dynamic">
                    <mat-label i18n>Változat</mat-label>
                    <mat-select [value]="c.budget?.id" (valueChange)="budgetId.set($event)">
                      @for (b of c.budgets; track b.id) {
                        <mat-option [value]="b.id">
                          {{ b.versionNo }}. · {{ b.total | bfMoney }}
                          @if (b.status === 'active') {
                            <ng-container i18n>(érvényes)</ng-container>
                          }
                        </mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                }
              </h2>
              @if (c.budget; as b) {
                <p class="secondary">
                  {{ b.versionNo }}. <ng-container i18n>változat</ng-container>,
                  {{ sourceLabels[b.sourceType] }}
                  @if (b.sourceEstimate; as se) {
                    (<a [routerLink]="['/estimates', se.id]">{{ se.estimateNo }}</a
                    >)
                  }
                  · {{ b.createdAt | date: 'yyyy. MM. dd.' }}
                  @if (b.reason) {
                    · {{ b.reason }}
                  }
                  @if (b.status === 'superseded') {
                    · <strong i18n>felülírt változat</strong>
                  }
                </p>
                <dl class="totals">
                  @for (cat of categories; track cat) {
                    @if (b.byCategory[cat] !== '0.00') {
                      <dt>{{ categoryLabels[cat] }}</dt>
                      <dd>{{ b.byCategory[cat] | bfMoney }}</dd>
                    }
                  }
                  <dt class="strong" i18n>Tervezett költség</dt>
                  <dd class="strong">{{ b.total | bfMoney }}</dd>
                </dl>
                @if (b.lines.length > 0) {
                  <div class="table-scroll">
                    <table class="lines">
                      <thead>
                        <tr>
                          <th i18n>Munkafázis</th>
                          <th i18n>Kategória</th>
                          <th class="num" i18n>Összeg</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (l of b.lines; track $index) {
                          <tr>
                            <td>{{ l.phase?.name ?? generalLabel }}</td>
                            <td>{{ categoryLabels[l.category] }}</td>
                            <td class="num">{{ l.amountNet | bfMoney }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              } @else {
                <p class="empty" i18n>
                  Még nincs költségkeret. Az elfogadott ajánlat mögötti költségvetésből jön létre.
                </p>
              }
            </section>
          }

          @if (c.requirements; as reqs) {
            <section class="card">
              <h2 i18n>Tervezett anyagszükséglet</h2>
              @if (reqs.length === 0) {
                <p class="empty" i18n>Nincs tervezett anyag.</p>
              } @else {
                <div class="table-scroll">
                  <table class="lines">
                    <thead>
                      <tr>
                        <th i18n>Anyag</th>
                        <th i18n>Munkafázis</th>
                        <th class="num" i18n>Tervezett</th>
                        <th class="num" i18n>Foglalt / kiadva</th>
                        @if (canSeeFinance()) {
                          <th class="num hide-sm" i18n>Tervezett érték</th>
                        }
                        @if (canMove()) {
                          <th></th>
                        }
                      </tr>
                    </thead>
                    <tbody>
                      @for (r of reqs; track r.id) {
                        <tr>
                          <td>
                            {{ r.name }}
                            @if (r.material) {
                              <span class="secondary block">{{ r.material.sku }}</span>
                            }
                          </td>
                          <td>{{ r.phase?.name ?? '–' }}</td>
                          <td class="num nowrap">
                            {{ r.plannedQty | bfDecimal: 4 : true }} {{ r.unitCode }}
                          </td>
                          <td class="num nowrap">
                            {{ r.reserved | bfDecimal: 4 : true }} /
                            {{ r.issued | bfDecimal: 4 : true }}
                          </td>
                          @if (canSeeFinance()) {
                            <td class="num hide-sm">{{ r.plannedTotal | bfMoney }}</td>
                          }
                          @if (canMove()) {
                            <td class="num nowrap actions">
                              @if (r.material) {
                                <button
                                  mat-icon-button
                                  (click)="reserve(r)"
                                  i18n-matTooltip
                                  matTooltip="Foglalás raktárból"
                                  i18n-aria-label
                                  aria-label="Foglalás raktárból"
                                >
                                  <mat-icon svgIcon="bookmark_add" />
                                </button>
                                <button
                                  mat-icon-button
                                  (click)="issue(r)"
                                  i18n-matTooltip
                                  matTooltip="Kiadás a projektre"
                                  i18n-aria-label
                                  aria-label="Kiadás a projektre"
                                >
                                  <mat-icon svgIcon="output" />
                                </button>
                              }
                            </td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </section>
          }

          @if (c.actual) {
            <bf-project-cost-entries
              #costEntries
              [projectId]="project().id"
              [phases]="phases.value() ?? []"
              (changed)="data.reload()"
            />
          }
        </div>

        <aside>
          @if (c.contract; as k) {
            <section class="card">
              <h2 i18n>Szerződéses érték</h2>
              <dl class="totals">
                <dt i18n>Alapajánlat</dt>
                <dd>{{ k.original | bfMoney }}</dd>
                <dt i18n>Pótmunkák</dt>
                <dd>{{ k.changeOrders | bfMoney }}</dd>
                <dt i18n>Elmaradó munkák</dt>
                <dd>
                  @if (k.reductions !== '0.00') {
                    −
                  }
                  {{ k.reductions | bfMoney }}
                </dd>
                <dt class="strong" i18n>Jelenlegi érték</dt>
                <dd class="strong">{{ k.current | bfMoney }}</dd>
              </dl>
              <p class="secondary note" i18n>Nettó összegek, az elfogadott ajánlatokból.</p>
              @for (q of k.quotations; track q.id) {
                <a class="quote" [routerLink]="['/quotations', q.id]">
                  <span>
                    {{ q.quotationNo }} · {{ kindLabels[q.kind] }}
                    <span class="secondary block">{{ q.title }}</span>
                  </span>
                  <span class="num">{{ q.netTotal | bfMoney }}</span>
                </a>
              } @empty {
                <p class="empty" i18n>Még nincs elfogadott ajánlat.</p>
              }
            </section>
          }

          @if (canSeeEquipment()) {
            <section class="card">
              <h2 i18n>Eszközök a projekten</h2>
              @for (eq of equipment.value() ?? []; track eq.id) {
                <a class="quote" [routerLink]="['/equipment', eq.id]">
                  <span>
                    {{ eq.name }}
                    <span class="secondary block">
                      {{ eq.internalCode }}
                      @if (eq.currentAssignment?.employee; as emp) {
                        · {{ emp.fullName }}
                      }
                    </span>
                  </span>
                  @if (eq.currentAssignment?.expectedReturnAt; as back) {
                    <span class="num secondary" [class.over]="eq.currentAssignment?.overdue">
                      {{ back | date: 'MM. dd.' }}
                    </span>
                  }
                </a>
              } @empty {
                <p class="empty" i18n>Nincs kiadott eszköz.</p>
              }
            </section>
          }

          @if (canSeeEstimates()) {
            <section class="card">
              <h2>
                <ng-container i18n>Költségvetések</ng-container>
                @if (canCreateEstimate()) {
                  <button mat-button (click)="newEstimate()" i18n>+ Új</button>
                }
              </h2>
              @for (e of estimates.value() ?? []; track e.id) {
                <a class="quote" [routerLink]="['/estimates', e.id]">
                  <span>
                    {{ e.estimateNo }} · {{ e.name }}
                    <span class="secondary block">
                      <bf-status-chip
                        [name]="statusLabels[e.status]"
                        [color]="statusColors[e.status]"
                      />
                    </span>
                  </span>
                  <span class="num">{{ e.netPrice | bfMoney }}</span>
                </a>
              } @empty {
                <p class="empty" i18n>Nincs költségvetés a projekthez.</p>
              }
            </section>
          }
        </aside>
      </div>
    }
  `,
  styleUrls: ['../../../shared/ui/detail-page.scss'],
  styles: `
    dl.result {
      display: grid;
      grid-template-columns: 1fr max-content;
      gap: 6px 24px;
      margin: 0 0 8px;
      dd {
        margin: 0;
        text-align: right;
        white-space: nowrap;
      }
    }
    dl.income {
      padding-top: 8px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    a.invoice {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      color: inherit;
      text-decoration: none;
    }
    a.invoice:last-of-type {
      border-bottom: none;
    }
    a.invoice .num {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      white-space: nowrap;
    }
    .block {
      display: block;
    }
    .card h2 {
      flex-wrap: wrap;
    }
    .version {
      width: 280px;
      max-width: 100%;
      font: var(--mat-sys-body-medium);
    }
    dl.totals {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 6px 16px;
      margin: 12px 0;
      dt,
      dd {
        margin: 0;
      }
      dd {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .strong {
        padding-top: 6px;
        border-top: 1px solid var(--mat-sys-outline-variant);
        font-weight: 600;
      }
    }
    .table-scroll {
      overflow-x: auto;
    }
    table.lines {
      width: 100%;
      border-collapse: collapse;
      th,
      td {
        padding: 8px 6px;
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
    }
    .nowrap {
      white-space: nowrap;
    }
    .over {
      color: var(--mat-sys-error);
      font-weight: 600;
    }
    tr.total td {
      font-weight: 600;
      border-bottom: none;
    }
    td.actions button {
      margin: -8px 0;
    }
    @media (max-width: 599.98px) {
      .hide-sm {
        display: none;
      }
      table.perf {
        font: var(--mat-sys-body-small);
        th,
        td {
          padding: 6px 3px;
        }
      }
    }
    .block {
      display: block;
    }
    .note {
      margin: 0 0 8px;
    }
    .empty {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    a.quote {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
      color: inherit;
      text-decoration: none;
      .num {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      &:hover {
        color: var(--mat-sys-primary);
      }
    }
  `,
})
export class ProjectCommercials {
  readonly project = input.required<Project>();
  private readonly api = inject(ProjectsApi);
  private readonly estimatesApi = inject(EstimatesApi);
  private readonly equipmentApi = inject(EquipmentApi);
  private readonly invoicesApi = inject(InvoicesApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);

  protected readonly categories = Object.keys(BUDGET_CATEGORY_LABELS) as BudgetCategory[];
  protected readonly categoryLabels = BUDGET_CATEGORY_LABELS;
  protected readonly sourceLabels = BUDGET_SOURCE_LABELS;
  protected readonly kindLabels = QUOTATION_KIND_LABELS;
  protected readonly statusLabels = ESTIMATE_STATUS_LABELS;
  protected readonly statusColors = ESTIMATE_STATUS_COLORS;
  protected readonly generalLabel = $localize`Általános`;

  protected readonly canSeeFinance = computed(() => hasPermission(this.grants(), 'finance.read'));
  protected readonly canSeeEquipment = computed(() =>
    hasPermission(this.grants(), 'equipment.read'),
  );
  protected readonly canMove = computed(() =>
    hasPermission(this.grants(), 'inventory.stock-movement'),
  );
  private readonly snackBar = inject(MatSnackBar);
  private readonly costEntries = viewChild<ProjectCostEntries>('costEntries');
  protected readonly canSeeEstimates = computed(() =>
    hasPermission(this.grants(), 'cost-estimation.read'),
  );
  protected readonly canCreateEstimate = computed(() =>
    hasPermission(this.grants(), 'cost-estimation.create'),
  );

  protected readonly budgetId = signal<string | undefined>(undefined);
  protected readonly data = rxResource({
    params: () => ({ id: this.project().id, budgetId: this.budgetId() }),
    stream: ({ params }) => this.api.commercials(params.id, params.budgetId),
  });
  protected readonly error = computed(() => {
    const e = this.data.error();
    return e ? generalErrorMessage(e) : null;
  });
  protected readonly estimates = rxResource({
    params: () => (this.canSeeEstimates() ? this.project().id : null),
    stream: ({ params }) =>
      params
        ? this.estimatesApi
            .list({ page: 1, pageSize: 50, sort: '-updatedAt', filters: { projectId: params } })
            .pipe(
              map((r) => r.data),
              catchError(() => of([])),
            )
        : of([]),
  });

  protected readonly equipment = rxResource({
    params: () => (this.canSeeEquipment() ? this.project().id : null),
    stream: ({ params }) =>
      params
        ? this.equipmentApi.list({ page: 1, pageSize: 50, filters: { projectId: params } }).pipe(
            map((r) => r.data),
            catchError(() => of([])),
          )
        : of([]),
  });

  protected readonly canManageFinance = computed(() =>
    hasPermission(this.grants(), 'finance.manage'),
  );
  protected readonly invoices = rxResource({
    params: () => (this.canSeeFinance() ? this.project().id : null),
    stream: ({ params }) =>
      params
        ? this.invoicesApi.list({ page: 1, pageSize: 50, filters: { projectId: params } }).pipe(
            map((r) => r.data),
            catchError(() => of([])),
          )
        : of([]),
  });
  protected readonly invoiceStateOf = invoiceState;

  protected invoiceKind(k: InvoiceKind): string {
    return INVOICE_KIND_LABELS[k];
  }

  protected recordInvoice(): void {
    const p = this.project();
    this.dialog
      .open<InvoiceDialog, InvoiceDialogData, Invoice>(InvoiceDialog, {
        data: { invoice: null, project: { id: p.id, projectNo: p.projectNo, name: p.name } },
        width: '640px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((i) => {
        if (i) {
          this.invoices.reload();
          this.data.reload();
        }
      });
  }

  protected readonly phases = rxResource({
    params: () => (this.canSeeFinance() ? this.project().id : null),
    stream: ({ params }) =>
      params ? this.api.phases(params).pipe(catchError(() => of([]))) : of([]),
  });

  private materialOf(r: MaterialRequirement) {
    return { id: r.material!.id, sku: r.material!.sku, name: r.name, unitCode: r.unitCode };
  }

  protected reserve(r: MaterialRequirement & RequirementCoverage): void {
    this.dialog
      .open<ReservationDialog, ReservationDialogData, MaterialReservation>(ReservationDialog, {
        data: {
          projectId: this.project().id,
          phaseId: r.phase?.id ?? null,
          requirementId: r.id,
          material: this.materialOf(r),
          quantity: trimZeros(r.missing),
        },
        width: '520px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((res) => {
        if (!res) return;
        this.snackBar.open($localize`Lefoglalva.`, undefined, { duration: 3000 });
        this.data.reload();
      });
  }

  protected issue(r: MaterialRequirement & RequirementCoverage): void {
    const p = this.project();
    this.dialog
      .open<MovementDialog, MovementDialogData, MovementBatch>(MovementDialog, {
        data: {
          mode: 'issue',
          project: { id: p.id, projectNo: p.projectNo, name: p.name },
          phaseId: r.phase?.id ?? null,
          lines: [{ material: this.materialOf(r) }],
        },
        width: '820px',
        maxWidth: '96vw',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((batch) => {
        if (!batch) return;
        this.snackBar.open($localize`Kiadva.`, undefined, { duration: 3000 });
        this.data.reload();
        this.costEntries()?.reload();
      });
  }

  protected newEstimate(): void {
    const p = this.project();
    this.dialog
      .open<NewEstimateDialog, NewEstimateData, CostEstimate>(NewEstimateDialog, {
        data: {
          customer: { id: p.customer.id, name: p.customer.name },
          project: { id: p.id, projectNo: p.projectNo, name: p.name },
        },
        width: '560px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((e) => {
        if (e) void this.router.navigate(['/estimates', e.id]);
      });
  }
}
