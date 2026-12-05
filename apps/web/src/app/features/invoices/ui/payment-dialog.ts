import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  PAYMENT_METHODS,
  type Expense,
  type Invoice,
  type PaymentMethod,
} from '@buildflow/contracts';
import type { Observable } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { MoneyPipe, decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { InvoicesApi } from '../data-access/invoices.api';
import { PAYMENT_METHOD_LABELS } from './invoice-labels';

export interface PaymentData {
  kind: 'invoice' | 'expense';
  id: string;
  label: string;
  outstanding: string;
}

/** Records a payment on an invoice (received) or an expense (paid out). */
@Component({
  selector: 'bf-payment-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ data.kind === 'invoice' ? receivedTitle : paidTitle }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note">
          {{ data.label }} · <ng-container i18n>nyitott:</ng-container>
          <strong>{{ data.outstanding | bfMoney }}</strong>
        </p>
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Összeg (bruttó)</mat-label>
            <input matInput inputmode="decimal" formControlName="amount" />
            @if (form.controls.amount.hasError('server')) {
              <mat-error>{{ form.controls.amount.getError('server') }}</mat-error>
            } @else if (form.controls.amount.invalid) {
              <mat-error i18n>Pozitív összeg, legfeljebb 2 tizedes.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Dátum</mat-label>
            <input matInput type="date" formControlName="paidOn" />
            @if (form.controls.paidOn.hasError('server')) {
              <mat-error>{{ form.controls.paidOn.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Mód</mat-label>
            <mat-select formControlName="method">
              @for (m of methods; track m) {
                <mat-option [value]="m">{{ methodLabels[m] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Hivatkozás (pl. bankszámla-kivonat)</mat-label>
            <input matInput formControlName="reference" />
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Rögzítés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0 12px;
      }
      @media (max-width: 599.98px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
})
export class PaymentDialog {
  protected readonly data = inject<PaymentData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesApi);
  protected readonly receivedTitle = $localize`Befizetés rögzítése`;
  protected readonly paidTitle = $localize`Kifizetés rögzítése`;
  protected readonly methods = PAYMENT_METHODS;
  protected readonly methodLabels = PAYMENT_METHOD_LABELS;
  protected readonly form = new FormGroup({
    amount: new FormControl(decimalToInput(this.data.outstanding), {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(2, { positive: true })],
    }),
    paidOn: new FormControl(new Date().toLocaleDateString('sv-SE'), {
      nonNullable: true,
      validators: Validators.required,
    }),
    method: new FormControl<PaymentMethod>(this.data.kind === 'invoice' ? 'transfer' : 'cash', {
      nonNullable: true,
    }),
    reference: new FormControl('', { nonNullable: true, validators: Validators.maxLength(200) }),
  });
  protected readonly state = new DialogSaveState<Invoice | Expense>(
    this.form,
    inject(MatDialogRef),
  );

  protected save(): void {
    const v = this.form.getRawValue();
    const body = {
      amount: parseDecimalInput(v.amount, 2) ?? v.amount,
      paidOn: v.paidOn,
      method: v.method,
      reference: v.reference.trim() || null,
    };
    this.state.run((): Observable<Invoice | Expense> =>
      this.data.kind === 'invoice'
        ? this.api.payInvoice(this.data.id, body)
        : this.api.payExpense(this.data.id, body),
    );
  }
}
