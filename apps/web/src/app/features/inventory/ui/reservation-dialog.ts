import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { MaterialReservation, StockRow } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { DecimalPipe, parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import type { MaterialRef } from '../../catalog/ui/material-picker';
import { InventoryApi } from '../data-access/inventory.api';

export interface ReservationDialogData {
  projectId: string;
  phaseId: string | null;
  requirementId: string | null;
  material: MaterialRef;
  /** Suggested quantity (what is still missing). */
  quantity: string;
}

/** Reserves a planned material in a warehouse, showing the free stock of each warehouse. */
@Component({
  selector: 'bf-reservation-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    DecimalPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Anyag foglalása</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note">{{ data.material.name }} · {{ data.material.sku }}</p>
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Raktár</mat-label>
            <mat-select formControlName="warehouseId">
              @for (s of stock(); track s.warehouse.id) {
                <mat-option [value]="s.warehouse.id">
                  {{ s.warehouse.name }} ·
                  <ng-container i18n>szabad</ng-container>
                  {{ s.qtyAvailable | bfDecimal: 4 : true }} {{ data.material.unitCode }}
                </mat-option>
              } @empty {
                <mat-option disabled i18n>Nincs készlet egyik raktárban sem.</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Mennyiség</mat-label>
            <input matInput formControlName="quantity" inputmode="decimal" />
            <span matTextSuffix>{{ data.material.unitCode }}</span>
            @if (form.controls.quantity.hasError('server')) {
              <mat-error>{{ form.controls.quantity.getError('server') }}</mat-error>
            } @else if (form.controls.quantity.invalid) {
              <mat-error i18n>Pozitív szám.</mat-error>
            }
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Foglalás</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class ReservationDialog {
  protected readonly data = inject<ReservationDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(InventoryApi);

  protected readonly stock = signal<StockRow[]>([]);

  protected readonly form = new FormGroup({
    warehouseId: new FormControl<string | null>(null, Validators.required),
    quantity: new FormControl(this.data.quantity, {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4, { positive: true })],
    }),
  });
  protected readonly state = new DialogSaveState<MaterialReservation>(
    this.form,
    inject(MatDialogRef),
  );

  constructor() {
    this.api
      .stock({ page: 1, pageSize: 100, filters: { materialId: this.data.material.id } })
      .subscribe((r) => {
        this.stock.set(r.data);
        // The first warehouse with free stock.
        const free = r.data.find((row) => !/^-?0+(\.0+)?$/.test(row.qtyAvailable));
        if (free && !this.form.controls.warehouseId.value) {
          this.form.controls.warehouseId.setValue(free.warehouse.id);
        }
      });
  }

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.reserve({
        projectId: this.data.projectId,
        phaseId: this.data.phaseId,
        requirementId: this.data.requirementId,
        materialId: this.data.material.id,
        warehouseId: v.warehouseId ?? '',
        quantity: parseDecimalInput(v.quantity, 4) ?? v.quantity,
      }),
    );
  }
}
