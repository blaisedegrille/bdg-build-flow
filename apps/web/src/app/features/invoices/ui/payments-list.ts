import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import type { Payment, PaymentMethod } from '@buildflow/contracts';
import { MoneyPipe } from '../../../shared/format/decimal';
import { PAYMENT_METHOD_LABELS } from './invoice-labels';

/** The payments of an invoice or expense; reversed ones are struck through. */
@Component({
  selector: 'bf-payments-list',
  imports: [DatePipe, MoneyPipe, MatButtonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (p of payments(); track p.id) {
      <div class="payment" [class.reversed]="p.reversed" [class.reversal]="p.reversalOfId">
        <div>
          <strong>{{ p.amount | bfMoney }}</strong>
          <div class="secondary">
            {{ p.paidOn | date: 'yyyy. MM. dd.' }} · {{ methodName(p.method) }}
            @if (p.reference) {
              · {{ p.reference }}
            }
          </div>
          @if (p.notes) {
            <div class="secondary">{{ p.notes }}</div>
          }
        </div>
        @if (canManage() && !p.reversed && !p.reversalOfId) {
          <button
            mat-icon-button
            (click)="reverse.emit(p)"
            i18n-aria-label
            aria-label="Fizetés sztornózása"
            i18n-title
            title="Sztornó"
          >
            <mat-icon svgIcon="undo" />
          </button>
        }
      </div>
    } @empty {
      <p class="empty" i18n>Még nincs fizetés.</p>
    }
  `,
  styles: `
    .payment {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .payment:last-child {
      border-bottom: none;
    }
    .reversed strong {
      text-decoration: line-through;
    }
    .reversed,
    .reversal {
      opacity: 0.7;
    }
    .secondary,
    .empty {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
  `,
})
export class PaymentsList {
  readonly payments = input.required<Payment[]>();
  readonly canManage = input(false);
  readonly reverse = output<Payment>();

  protected methodName(m: PaymentMethod): string {
    return PAYMENT_METHOD_LABELS[m];
  }
}
