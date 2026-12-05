import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { hasPermission, type Invoice, type Payment } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { MoneyPipe } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { ReasonDialog, type ReasonData } from '../../../shared/ui/reason-dialog';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { InvoicesApi } from '../data-access/invoices.api';
import { InvoiceDialog, type InvoiceDialogData } from '../ui/invoice-dialog';
import { INVOICE_KIND_LABELS } from '../ui/invoice-labels';
import { invoiceState } from '../ui/invoice-state';
import { PaymentDialog, type PaymentData } from '../ui/payment-dialog';
import { PaymentsList } from '../ui/payments-list';

/** One invoice: amounts, payments received, corrections. */
@Component({
  selector: 'bf-invoice-page',
  imports: [
    DatePipe,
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
    <a mat-button routerLink="/invoices" class="back">
      <mat-icon svgIcon="arrow_back" />
      <ng-container i18n>Számlák</ng-container>
    </a>
    @if (invoice.isLoading() || busy()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    @if (invoice.value(); as i) {
      <bf-page-header [title]="i.invoiceNumber" [subtitle]="i.customer.name">
        @if (canManage() && i.status === 'issued') {
          @if (i.payments.length === 0 || i.paid === '0.00') {
            <button mat-button (click)="cancel(i)" i18n>Érvénytelenítés</button>
            <button mat-stroked-button (click)="edit(i)">
              <mat-icon svgIcon="edit" />
              <ng-container i18n>Javítás</ng-container>
            </button>
          }
          @if (i.paymentStatus !== 'paid') {
            <button mat-flat-button (click)="pay(i)">
              <mat-icon svgIcon="add" />
              <ng-container i18n>Befizetés</ng-container>
            </button>
          }
        }
      </bf-page-header>

      <div class="badges">
        <bf-status-chip [name]="state(i).name" [color]="state(i).color" />
        <span class="chip">{{ kindLabels[i.kind] }}</span>
      </div>
      @if (i.status === 'cancelled') {
        <p class="alert" role="alert">
          <ng-container i18n>Érvénytelenítve:</ng-container> {{ i.cancelReason }}
        </p>
      }

      <div class="layout">
        <div>
          <section class="card">
            <h2 i18n>Összegek</h2>
            <dl class="amounts">
              <dt i18n>Nettó</dt>
              <dd>{{ i.net | bfMoney }}</dd>
              <dt><ng-container i18n>ÁFA</ng-container> ({{ i.vatRate.code }})</dt>
              <dd>{{ i.vat | bfMoney }}</dd>
              <dt i18n>Bruttó</dt>
              <dd>
                <strong>{{ i.gross | bfMoney }}</strong>
              </dd>
              <dt i18n>Befizetve</dt>
              <dd>{{ i.paid | bfMoney }}</dd>
              @if (i.status === 'issued') {
                <dt i18n>Nyitott</dt>
                <dd [class.warn]="i.overdue">
                  <strong>{{ i.outstanding | bfMoney }}</strong>
                </dd>
              }
            </dl>
          </section>
          <section class="card">
            <h2 i18n>Befizetések</h2>
            <bf-payments-list
              [payments]="i.payments"
              [canManage]="canManage()"
              (reverse)="reversePayment($event)"
            />
          </section>
        </div>
        <aside>
          <section class="card">
            <h2 i18n>Adatok</h2>
            <dl class="facts">
              <dt i18n>Projekt</dt>
              <dd>
                <a [routerLink]="['/projects', i.project.id]">{{ i.project.projectNo }}</a>
                <span class="secondary block">{{ i.project.name }}</span>
              </dd>
              <dt i18n>Kelt</dt>
              <dd>{{ i.issueDate | date: 'yyyy. MM. dd.' }}</dd>
              @if (i.fulfilmentDate) {
                <dt i18n>Teljesítés</dt>
                <dd>{{ i.fulfilmentDate | date: 'yyyy. MM. dd.' }}</dd>
              }
              <dt i18n>Fizetési határidő</dt>
              <dd [class.warn]="i.overdue">{{ i.dueDate | date: 'yyyy. MM. dd.' }}</dd>
              <dt i18n>Rögzítette</dt>
              <dd>
                {{ i.createdBy?.fullName ?? '–' }}
                <span class="secondary block">{{ i.createdAt | date: 'yyyy. MM. dd. HH:mm' }}</span>
              </dd>
            </dl>
            @if (i.description) {
              <p class="pre">{{ i.description }}</p>
            }
          </section>
        </aside>
      </div>
    }
  `,
  styleUrl: '../../../shared/ui/detail-page.scss',
  styles: `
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
    dl.amounts {
      display: grid;
      grid-template-columns: 1fr max-content;
      gap: 6px 24px;
      margin: 0;
      max-width: 360px;
      dd {
        margin: 0;
        text-align: right;
      }
    }
    .warn {
      color: var(--mat-sys-error);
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
  `,
})
export class InvoicePage {
  private readonly api = inject(InvoicesApi);
  private readonly dialog = inject(MatDialog);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  protected readonly kindLabels = INVOICE_KIND_LABELS;
  protected readonly state = invoiceState;

  protected readonly invoice = rxResource({ stream: () => this.api.get(this.id) });
  protected readonly busy = signal(false);
  private readonly actionError = signal<string | null>(null);
  protected readonly error = computed(() => {
    const e = this.invoice.error();
    return this.actionError() ?? (e ? generalErrorMessage(e) : null);
  });
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'finance.manage'));

  protected pay(i: Invoice): void {
    this.dialog
      .open<PaymentDialog, PaymentData, Invoice>(PaymentDialog, {
        data: { kind: 'invoice', id: i.id, label: i.invoiceNumber, outstanding: i.outstanding },
        width: '560px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((updated) => {
        if (updated) this.invoice.set(updated);
      });
  }

  protected edit(i: Invoice): void {
    this.dialog
      .open<InvoiceDialog, InvoiceDialogData, Invoice>(InvoiceDialog, {
        data: { invoice: i },
        width: '640px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .subscribe((updated) => {
        if (updated) this.invoice.set(updated);
      });
  }

  protected cancel(i: Invoice): void {
    this.ask(
      {
        title: $localize`Számla érvénytelenítése`,
        message: $localize`A sztornó számlát a számlázóprogramban állítsd ki; itt a számla érvénytelenítettként marad meg.`,
        label: $localize`Az érvénytelenítés oka`,
        confirm: $localize`Érvénytelenítés`,
      },
      (reason) => {
        this.busy.set(true);
        this.api.cancel(i.id, i.version, reason).subscribe({
          next: (updated) => {
            this.busy.set(false);
            this.invoice.set(updated);
          },
          error: (e: unknown) => this.fail(e),
        });
      },
    );
  }

  protected reversePayment(p: Payment): void {
    this.ask(
      {
        title: $localize`Befizetés sztornózása`,
        message: $localize`A befizetés ellentétes tétellel visszavezetésre kerül; az eredeti megmarad.`,
        label: $localize`A sztornó oka`,
        confirm: $localize`Sztornó`,
      },
      (reason) => {
        this.busy.set(true);
        this.api.reversePayment(p.id, reason).subscribe({
          next: () => {
            this.busy.set(false);
            this.invoice.reload();
          },
          error: (e: unknown) => this.fail(e),
        });
      },
    );
  }

  private ask(data: ReasonData, then: (reason: string) => void): void {
    this.actionError.set(null);
    this.dialog
      .open<ReasonDialog, ReasonData, string>(ReasonDialog, {
        data,
        width: '480px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((reason) => {
        if (reason) then(reason);
      });
  }

  private fail(e: unknown): void {
    this.busy.set(false);
    this.actionError.set(generalErrorMessage(e));
  }
}
