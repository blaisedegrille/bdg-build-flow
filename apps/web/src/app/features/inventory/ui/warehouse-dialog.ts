import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { Warehouse } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { InventoryApi } from '../data-access/inventory.api';

/** Creates or edits a warehouse (a store, a container on site, a van). */
@Component({
  selector: 'bf-warehouse-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data) {
        <ng-container i18n>Raktár szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új raktár</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Kód</mat-label>
            <input matInput formControlName="code" i18n-placeholder placeholder="pl. KONT1" />
            @if (form.controls.code.hasError('server')) {
              <mat-error>{{ form.controls.code.getError('server') }}</mat-error>
            } @else if (form.controls.code.invalid) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Megnevezés</mat-label>
            <input matInput formControlName="name" />
            @if (form.controls.name.invalid) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Cím vagy hely</mat-label>
            <input matInput formControlName="address" />
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <textarea matInput formControlName="notes" rows="2"></textarea>
          </mat-form-field>
          <mat-checkbox formControlName="isDefault" class="wide" i18n
            >Alapértelmezett raktár</mat-checkbox
          >
          @if (data) {
            <mat-checkbox formControlName="isActive" class="wide" i18n>Aktív</mat-checkbox>
            @if (form.controls.isActive.hasError('server')) {
              <p class="alert wide">{{ form.controls.isActive.getError('server') }}</p>
            }
          }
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
export class WarehouseDialog {
  protected readonly data = inject<Warehouse | null>(MAT_DIALOG_DATA);
  private readonly api = inject(InventoryApi);

  protected readonly form = new FormGroup({
    code: new FormControl(this.data?.code ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(30)],
    }),
    name: new FormControl(this.data?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    address: new FormControl(this.data?.address ?? '', { nonNullable: true }),
    notes: new FormControl(this.data?.notes ?? '', { nonNullable: true }),
    isDefault: new FormControl(this.data?.isDefault ?? false, { nonNullable: true }),
    isActive: new FormControl(this.data?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<Warehouse>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    const body = {
      code: v.code.trim(),
      name: v.name.trim(),
      address: v.address.trim() || null,
      notes: v.notes.trim() || null,
      isDefault: v.isDefault,
    };
    this.state.run(() =>
      this.data
        ? this.api.updateWarehouse(this.data.id, {
            ...body,
            isActive: v.isActive,
            version: this.data.version,
          })
        : this.api.createWarehouse(body),
    );
  }
}
