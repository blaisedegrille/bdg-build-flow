import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import type { Material, SupplierMaterial } from '@buildflow/contracts';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CatalogApi } from '../data-access/catalog.api';
import { SupplierPicker, type SupplierRef } from './supplier-picker';

export interface SupplierLinkData {
  material: Material;
  link: SupplierMaterial | null;
}

@Component({
  selector: 'bf-supplier-link-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSlideToggleModule,
    SupplierPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data.link) {
        <ng-container i18n>Szállítói adatok</ng-container>
      } @else {
        <ng-container i18n>Szállító hozzáadása</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <bf-supplier-picker class="wide" [control]="form.controls.supplier" />
          <mat-form-field>
            <mat-label i18n>Szállítói cikkszám</mat-label>
            <input matInput formControlName="supplierSku" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kiszerelés</mat-label>
            <input matInput formControlName="packSize" inputmode="decimal" />
            <span matTextSuffix>{{ data.material.unitCode }}</span>
            @if (form.controls.packSize.invalid) {
              <mat-error i18n>Pozitív szám.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Szállítási idő</mat-label>
            <input matInput type="number" min="0" max="365" formControlName="leadTimeDays" />
            <span matTextSuffix i18n>nap</span>
          </mat-form-field>
          <mat-slide-toggle formControlName="isPreferred" i18n
            >Elsődleges szállító</mat-slide-toggle
          >
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Mentés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class SupplierLinkDialog {
  protected readonly data = inject<SupplierLinkData>(MAT_DIALOG_DATA);
  private readonly api = inject(CatalogApi);
  private readonly link = this.data.link;

  protected readonly form = new FormGroup({
    supplier: new FormControl<SupplierRef | null>(
      { value: this.link?.supplier ?? null, disabled: !!this.link },
      { validators: Validators.required },
    ),
    supplierSku: new FormControl(this.link?.supplierSku ?? '', {
      nonNullable: true,
      validators: Validators.maxLength(100),
    }),
    packSize: new FormControl(decimalToInput(this.link?.packSize ?? ''), {
      nonNullable: true,
      validators: decimalValidator(4, { positive: true }),
    }),
    leadTimeDays: new FormControl<number | null>(this.link?.leadTimeDays ?? null, {
      validators: [Validators.min(0), Validators.max(365)],
    }),
    isPreferred: new FormControl(this.link?.isPreferred ?? false, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<Material>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    if (!v.supplier) {
      this.form.controls.supplier.markAsTouched();
      return;
    }
    const supplierId = v.supplier.id;
    this.state.run(() =>
      this.api.saveSupplierLink(this.data.material.id, {
        supplierId,
        supplierSku: v.supplierSku.trim() || null,
        packSize: v.packSize.trim() ? parseDecimalInput(v.packSize) : null,
        leadTimeDays: v.leadTimeDays ?? null,
        isPreferred: v.isPreferred,
      }),
    );
  }
}
