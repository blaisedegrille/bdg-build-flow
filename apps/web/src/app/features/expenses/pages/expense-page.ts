import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import {
  hasPermission,
  type Expense,
  type ExpenseStatus,
  type Payment,
} from '@buildflow/contracts';
import type { Observable } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { ReasonDialog, type ReasonData } from '../../../shared/ui/reason-dialog';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { COST_CATEGORY_LABELS } from '../../inventory/ui/inventory-labels';
import { InvoicesApi } from '../../invoices/data-access/invoices.api';
import { PaymentDialog, type PaymentData } from '../../invoices/ui/payment-dialog';
import { PaymentsList } from '../../invoices/ui/payments-list';
import { ExpensesApi } from '../data-access/expenses.api';
import {
  ALLOCATION_LABELS,
  EXPENSE_STATUS_COLORS,
  EXPENSE_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from '../ui/expense-labels';

/** One expense with its lines and where each was booked; post, void or delete. */
@Component({
  selector: 'bf-expense-page',
  imports: [
    DatePipe,
    DecimalPipe,
    MoneyPipe,
    PageHeader,
    PaymentsList,
    RouterLink,
    StatusChip,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a mat-button routerLink="/expenses" class="back">
      <mat-icon svgIcon="arrow_back" />
      <ng-container i18n>Kiadások</ng-container>
    </a>
    @if (expense.isLoading() || busy()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    @if (expense.value(); as x) {
      <bf-page-header [title]="x.supplier?.name ?? x.vendorName ?? ''" [subtitle]="subtitle(x)">
        @if (canManage()) {
          @if (x.status === 'draft') {
            <button mat-button (click)="remove(x)" i18n>Törlés</button>
            <a mat-stroked-button [routerLink]="['/expenses', x.id, 'edit']">
              <mat-icon svgIcon="edit" />
              <ng-container i18n>Szerkesztés</ng-container>
            </a>
            <button mat-flat-button [disabled]="busy()" (click)="post(x)">
              <mat-icon svgIcon="check" />
              <ng-container i18n>Könyvelés</ng-container>
            </button>
          }
          @if (x.status === 'posted') {
            @if (x.paymentStatus !== 'paid') {
              <button mat-flat-button [disabled]="busy()" (click)="pay(x)">
                <mat-icon svgIcon="add" />
                <ng-container i18n>Kifizetés</ng-container>
              </button>
            }
            <button mat-stroked-button [disabled]="busy()" (click)="voidExpense(x)">
              <mat-icon svgIcon="undo" />
              <ng-container i18n>Sztornó</ng-container>
            </button>
          }
        }
      </bf-page-header>

      <div class="badges">
        <bf-status-chip [name]="statusName(x.status)" [color]="statusColor(x.status)" />
        @if (x.status === 'posted') {
          <span class="chip">{{ paymentLabels[x.paymentStatus] }}</span>
        }
      </div>
      @if (x.status === 'voided') {
        <p class="alert" role="alert">
          <ng-container i18n>Sztornózva:</ng-container> {{ x.voidReason }}
        </p>
      }

      <div class="stack">
        <section class="card">
          <h2 i18n>Bizonylat</h2>
          <dl class="facts">
            <dt i18n>Bizonylatszám</dt>
            <dd>{{ x.documentNumber ?? '–' }}</dd>
            <dt i18n>Kelt</dt>
            <dd>{{ x.documentDate | date: 'yyyy. MM. dd.' }}</dd>
            @if (x.fulfilmentDate) {
              <dt i18n>Teljesítés</dt>
              <dd>{{ x.fulfilmentDate | date: 'yyyy. MM. dd.' }}</dd>
            }
            @if (x.dueDate) {
              <dt i18n>Fizetési határidő</dt>
              <dd>{{ x.dueDate | date: 'yyyy. MM. dd.' }}</dd>
            }
            <dt i18n>Rögzítette</dt>
            <dd>
              {{ x.createdBy?.fullName ?? '–' }}
              <span class="secondary block">{{ x.createdAt | date: 'yyyy. MM. dd. HH:mm' }}</span>
            </dd>
            @if (x.postedAt) {
              <dt i18n>Könyvelve</dt>
              <dd>
                {{ x.postedAt | date: 'yyyy. MM. dd. HH:mm' }}
                <span class="secondary block">{{ x.postedBy?.fullName }}</span>
              </dd>
            }
            @if (x.voidedAt) {
              <dt i18n>Sztornózva</dt>
              <dd>
                {{ x.voidedAt | date: 'yyyy. MM. dd. HH:mm' }}
                <span class="secondary block">{{ x.voidedBy?.fullName }}</span>
              </dd>
            }
          </dl>
          @if (x.notes) {
            <h3 i18n>Megjegyzés</h3>
            <p class="pre">{{ x.notes }}</p>
          }
        </section>
        <section class="card">
          <h2 i18n>Tételek</h2>
          <div class="table-scroll">
            <table class="lines">
              <thead>
                <tr>
                  <th i18n>Megnevezés</th>
                  <th i18n>Hova</th>
                  <th class="num" i18n>Mennyiség</th>
                  <th class="num" i18n>Egységár</th>
                  <th class="num" i18n>Nettó</th>
                  <th class="num" i18n>ÁFA</th>
                  <th class="num" i18n>Bruttó</th>
                </tr>
              </thead>
              <tbody>
                @for (l of x.lines; track l.id) {
                  <tr>
                    <td>
                      {{ l.description }}
                      @if (l.material) {
                        <div class="secondary">{{ l.material.sku }}</div>
                      }
                    </td>
                    <td>
                      @switch (l.allocation) {
                        @case ('project') {
                          <a class="nowrap" [routerLink]="['/projects', l.project?.id]">{{
                            l.project?.projectNo
                          }}</a>
                          <div class="secondary">
                            {{ categoryLabels[l.costCategory] }}
                            @if (l.phase) {
                              · {{ l.phase.name }}
                            }
                          </div>
                        }
                        @case ('warehouse') {
                          {{ l.warehouse?.name }}
                          <div class="secondary" i18n>raktárra</div>
                        }
                        @default {
                          {{ allocationLabels[l.allocation] }}
                        }
                      }
                    </td>
                    <td class="num nowrap">
                      {{ l.quantity | bfDecimal: 4 : true }} {{ l.unitCode }}
                    </td>
                    <td class="num nowrap">{{ l.unitPriceNet | bfMoney }}</td>
                    <td class="num nowrap">{{ l.net | bfMoney }}</td>
                    <td class="num nowrap">
                      {{ l.vat | bfMoney }}
                      <div class="secondary">{{ l.vatRate.code }}</div>
                    </td>
                    <td class="num nowrap">{{ l.gross | bfMoney }}</td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr>
                  <td colspan="4" i18n>Összesen</td>
                  <td class="num nowrap">{{ x.totalNet | bfMoney }}</td>
                  <td class="num nowrap">{{ x.totalVat | bfMoney }}</td>
                  <td class="num nowrap">{{ x.totalGross | bfMoney }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
        @if (x.status !== 'draft') {
          <section class="card">
            <h2>
              <ng-container i18n>Kifizetések</ng-container>
              <span class="secondary">
                <ng-container i18n>fizetve</ng-container> {{ x.paid | bfMoney }} ·
                <ng-container i18n>nyitott</ng-container> {{ x.outstanding | bfMoney }}
              </span>
            </h2>
            <bf-payments-list
              [payments]="x.payments"
              [canManage]="canManage()"
              (reverse)="reversePayment($event)"
            />
          </section>
        }
      </div>
    }
  `,
  styleUrl: '../../../shared/ui/detail-page.scss',
  styles: `
    dl.facts {
      grid-template-columns: repeat(auto-fill, minmax(120px, 150px) minmax(170px, 1fr));
    }
    .badges {
      display: flex;
      gap: 8px;
      align-items: center;
      margin-bottom: 12px;
    }
    .chip {
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-label-medium);
    }
    table.lines {
      width: 100%;
      border-collapse: collapse;
    }
    table.lines th,
    table.lines td {
      padding: 6px 8px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
      vertical-align: top;
    }
    table.lines th {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    table.lines tfoot td {
      font-weight: 600;
      border-bottom: none;
    }
    table.lines .num {
      text-align: right;
    }
    .nowrap {
      white-space: nowrap;
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .block {
      display: block;
    }
    .pre {
      white-space: pre-wrap;
    }
    h3 {
      margin: 16px 0 4px;
      font: var(--mat-sys-title-small);
    }
  `,
})
export class ExpensePage {
  private readonly api = inject(ExpensesApi);
  private readonly invoicesApi = inject(InvoicesApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  protected readonly allocationLabels = ALLOCATION_LABELS;
  protected readonly categoryLabels = COST_CATEGORY_LABELS;
  protected readonly paymentLabels = PAYMENT_STATUS_LABELS;

  protected readonly expense = rxResource({ stream: () => this.api.get(this.id) });
  protected readonly busy = signal(false);
  private readonly actionError = signal<string | null>(null);
  protected readonly error = computed(() => {
    const e = this.expense.error();
    return this.actionError() ?? (e ? generalErrorMessage(e) : null);
  });
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'finance.manage'));

  protected subtitle(x: Expense): string {
    return x.documentNumber ? `${x.expenseNo} · ${x.documentNumber}` : x.expenseNo;
  }

  protected statusName(s: ExpenseStatus): string {
    return EXPENSE_STATUS_LABELS[s];
  }

  protected statusColor(s: ExpenseStatus): string {
    return EXPENSE_STATUS_COLORS[s];
  }

  protected post(x: Expense): void {
    confirmAction(this.dialog, {
      title: $localize`Kiadás könyvelése`,
      message: $localize`A projektre szóló tételek a projekt költségei közé, a raktári tételek a készletre kerülnek. Könyvelés után a kiadás nem szerkeszthető, csak sztornózható.`,
      confirm: $localize`Könyvelés`,
    }).subscribe((ok) => {
      if (ok) this.run(this.api.post(x.id, x.version));
    });
  }

  protected voidExpense(x: Expense): void {
    this.dialog
      .open<ReasonDialog, ReasonData, string>(ReasonDialog, {
        data: {
          title: $localize`Kiadás sztornózása`,
          message: $localize`A projektköltségek sztornótételekkel visszavezetésre kerülnek, a raktárra vett anyag kikerül a készletből. Ha az anyagot már felhasználták, előbb a készletet kell korrigálni.`,
          label: $localize`A sztornó oka`,
          confirm: $localize`Sztornó`,
        },
        width: '480px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((reason) => {
        if (reason) this.run(this.api.void(x.id, x.version, reason));
      });
  }

  protected pay(x: Expense): void {
    this.dialog
      .open<PaymentDialog, PaymentData, Expense>(PaymentDialog, {
        data: {
          kind: 'expense',
          id: x.id,
          label: x.documentNumber ?? x.expenseNo,
          outstanding: x.outstanding,
        },
        width: '560px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((updated) => {
        if (updated) this.expense.set(updated);
      });
  }

  protected reversePayment(p: Payment): void {
    this.dialog
      .open<ReasonDialog, ReasonData, string>(ReasonDialog, {
        data: {
          title: $localize`Kifizetés sztornózása`,
          message: $localize`A kifizetés ellentétes tétellel visszavezetésre kerül; az eredeti megmarad.`,
          label: $localize`A sztornó oka`,
          confirm: $localize`Sztornó`,
        },
        width: '480px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((reason) => {
        if (!reason) return;
        this.busy.set(true);
        this.actionError.set(null);
        this.invoicesApi.reversePayment(p.id, reason).subscribe({
          next: () => {
            this.busy.set(false);
            this.expense.reload();
          },
          error: (e: unknown) => {
            this.busy.set(false);
            this.actionError.set(generalErrorMessage(e));
          },
        });
      });
  }

  protected remove(x: Expense): void {
    confirmAction(this.dialog, {
      title: $localize`Kiadás törlése`,
      message: $localize`A piszkozat véglegesen törlődik.`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.busy.set(true);
      this.api.remove(x.id).subscribe({
        next: () => void this.router.navigate(['/expenses']),
        error: (e: unknown) => {
          this.busy.set(false);
          this.actionError.set(generalErrorMessage(e));
        },
      });
    });
  }

  private run(request: Observable<Expense>): void {
    this.busy.set(true);
    this.actionError.set(null);
    request.subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.expense.set(updated);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.actionError.set(generalErrorMessage(e));
      },
    });
  }
}
