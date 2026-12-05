import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { Material, PriceType } from '@buildflow/contracts';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CatalogApi } from '../data-access/catalog.api';
import { SupplierPicker, type SupplierRef } from './supplier-picker';

export interface PriceDialogData {
  material: Material;
  supplier?: SupplierRef;
}

/** Today in local time as YYYY-MM-DD (the API refuses future prices). */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

@Component({
  selector: 'bf-price-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    SupplierPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Ár rögzítése</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <p class="note">{{ data.material.sku }} · {{ data.material.name }}</p>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Ár típusa</mat-label>
            <mat-select formControlName="priceType">
              <mat-option value="purchase" i18n>Beszerzési</mat-option>
              <mat-option value="selling" i18n>Eladási</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Nettó egységár</mat-label>
            <input matInput formControlName="unitPrice" inputmode="decimal" />
            <span matTextSuffix>Ft / {{ data.material.unitCode }}</span>
            @if (form.controls.unitPrice.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            } @else if (form.controls.unitPrice.invalid) {
              <mat-error i18n>Szám, legfeljebb 4 tizedes.</mat-error>
            }
          </mat-form-field>
          @if (priceType() === 'purchase') {
            <bf-supplier-picker
              class="wide"
              [control]="form.controls.supplier"
              i18n-label
              label="Szállító (üresen: alapár)"
            />
          }
          <mat-form-field>
            <mat-label i18n>Érvényes ettől</mat-label>
            <input matInput type="date" formControlName="validFrom" [max]="today" />
            @if (form.controls.validFrom.hasError('server')) {
              <mat-error>{{ form.controls.validFrom.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <input
              matInput
              formControlName="note"
              i18n-placeholder
              placeholder="pl. 2027-es árlista"
            />
          </mat-form-field>
        </div>
        <p class="note" i18n>
          Szállító nélküli beszerzési ár az anyag alapára lesz. A korábbi árak megmaradnak az
          ártörténetben.
        </p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Rögzítés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class PriceDialog {
  protected readonly data = inject<PriceDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(CatalogApi);
  protected readonly today = localToday();

  protected readonly form = new FormGroup({
    priceType: new FormControl<PriceType>('purchase', { nonNullable: true }),
    unitPrice: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4)],
    }),
    supplier: new FormControl<SupplierRef | null>(this.data.supplier ?? null),
    validFrom: new FormControl(this.today, { nonNullable: true }),
    note: new FormControl('', { nonNullable: true, validators: Validators.maxLength(500) }),
  });
  protected readonly priceType = toSignal(this.form.controls.priceType.valueChanges, {
    initialValue: this.form.controls.priceType.value,
  });
  protected readonly state = new DialogSaveState<Material>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    // Today means "now", so the new price is the latest one; earlier days start at midnight.
    const validFrom = !v.validFrom || v.validFrom === this.today ? null : v.validFrom;
    this.state.run(() =>
      this.api.recordPrice(this.data.material.id, {
        priceType: v.priceType,
        supplierId: v.priceType === 'purchase' ? (v.supplier?.id ?? null) : null,
        unitPrice: parseDecimalInput(v.unitPrice)!,
        validFrom,
        note: v.note.trim() || null,
      }),
    );
  }
}
