import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import {
  type BudgetCategory,
  type BudgetSource,
  type CostEstimate,
  type Project,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { catchError, map, of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { QUOTATION_KIND_LABELS } from '../../../shared/ui/labels';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { EstimatesApi } from '../../estimates/data-access/estimates.api';
import { ESTIMATE_STATUS_COLORS, ESTIMATE_STATUS_LABELS } from '../../estimates/ui/estimate-labels';
import { NewEstimateDialog, type NewEstimateData } from '../../estimates/ui/new-estimate-dialog';
import { ProjectsApi } from '../data-access/projects.api';

export const BUDGET_CATEGORY_LABELS: Record<BudgetCategory, string> = {
  material: $localize`Anyag`,
  labor: $localize`Munkadíj`,
  equipment: $localize`Gép`,
  subcontract: $localize`Alvállalkozó`,
  other: $localize`Egyéb közvetlen`,
  overhead: $localize`Rezsi, kockázat`,
};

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
          @if (c.budget || c.budgets.length > 0 || canSeeInternal()) {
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
                        <th class="num" i18n>Mennyiség</th>
                        @if (canSeeInternal()) {
                          <th class="num" i18n>Tervezett érték</th>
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
                          @if (canSeeInternal()) {
                            <td class="num">{{ r.plannedTotal | bfMoney }}</td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </section>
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

  protected readonly canSeeInternal = computed(() =>
    hasPermission(this.grants(), 'cost-estimation.view-internal'),
  );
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
