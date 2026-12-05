import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  EQUIPMENT_CONDITIONS,
  type EquipmentCondition,
  type EquipmentDetail,
} from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { treeOptions } from '../../catalog/ui/tree-options';
import { InventoryApi } from '../../inventory/data-access/inventory.api';
import { EquipmentApi } from '../data-access/equipment.api';
import { CONDITION_LABELS } from './equipment-labels';

/** "1 234,5" → "1234.5", empty → null. */
const decimal = (text: string, scale: number): string | null =>
  text.trim() ? (parseDecimalInput(text, scale) ?? text) : null;
/** "1234.5000" → "1234,5" for editing. */
const shown = (v: string | null | undefined): string =>
  !v ? '' : (v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v).replace('.', ',');

/** Creates or edits an item in the equipment register. */
@Component({
  selector: 'bf-equipment-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data) {
        <ng-container i18n>Eszköz szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új eszköz</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Belső azonosító</mat-label>
            <input
              matInput
              formControlName="internalCode"
              i18n-placeholder
              placeholder="pl. GEP-012"
            />
            @if (form.controls.internalCode.hasError('server')) {
              <mat-error>{{ form.controls.internalCode.getError('server') }}</mat-error>
            } @else if (form.controls.internalCode.invalid) {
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
          <mat-form-field>
            <mat-label i18n>Kategória</mat-label>
            <mat-select formControlName="categoryId">
              <mat-option [value]="null" i18n>Nincs</mat-option>
              @for (o of categoryOptions(); track o.node.id) {
                <mat-option [value]="o.node.id">{{ o.path }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Állapot</mat-label>
            <mat-select formControlName="condition">
              @for (c of conditions; track c) {
                <mat-option [value]="c">{{ conditionLabels[c] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Gyártó</mat-label>
            <input matInput formControlName="manufacturer" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Típus</mat-label>
            <input matInput formControlName="model" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Gyári szám</mat-label>
            <input matInput formControlName="serialNumber" />
            @if (form.controls.serialNumber.hasError('server')) {
              <mat-error>{{ form.controls.serialNumber.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Beszerzés dátuma</mat-label>
            <input matInput type="date" formControlName="purchaseDate" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Beszerzési ár (nettó)</mat-label>
            <input matInput formControlName="purchasePrice" inputmode="decimal" />
            <span matTextSuffix>Ft</span>
            @if (form.controls.purchasePrice.invalid) {
              <mat-error i18n>Összeg, legfeljebb 2 tizedesjeggyel.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Telephely (raktár)</mat-label>
            <mat-select formControlName="homeWarehouseId">
              <mat-option [value]="null" i18n>Nincs</mat-option>
              @for (w of warehouses.value() ?? []; track w.id) {
                <mat-option [value]="w.id">{{ w.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Tárolási hely</mat-label>
            <input
              matInput
              formControlName="storageLocation"
              i18n-placeholder
              placeholder="pl. 2. polc, gépszekrény"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Belső óradíj</mat-label>
            <input matInput formControlName="internalHourlyRate" inputmode="decimal" />
            <span matTextSuffix>Ft/óra</span>
            @if (form.controls.internalHourlyRate.invalid) {
              <mat-error i18n>Szám, legfeljebb 4 tizedesjeggyel.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Belső napidíj</mat-label>
            <input matInput formControlName="internalDailyRate" inputmode="decimal" />
            <span matTextSuffix>Ft/nap</span>
            @if (form.controls.internalDailyRate.invalid) {
              <mat-error i18n>Szám, legfeljebb 4 tizedesjeggyel.</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <textarea matInput formControlName="notes" rows="2"></textarea>
          </mat-form-field>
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
export class EquipmentDialog {
  protected readonly data = inject<EquipmentDetail | null>(MAT_DIALOG_DATA);
  private readonly api = inject(EquipmentApi);
  private readonly inventory = inject(InventoryApi);
  protected readonly conditions = EQUIPMENT_CONDITIONS;
  protected readonly conditionLabels = CONDITION_LABELS;

  private readonly categories = rxResource({ stream: () => this.api.categories() });
  protected readonly categoryOptions = computed(() => treeOptions(this.categories.value() ?? []));
  protected readonly warehouses = rxResource({
    stream: () => this.inventory.warehouses().pipe(catchError(() => of([]))),
  });

  protected readonly form = new FormGroup({
    internalCode: new FormControl(this.data?.internalCode ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50)],
    }),
    name: new FormControl(this.data?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    categoryId: new FormControl<string | null>(this.data?.category?.id ?? null),
    condition: new FormControl<EquipmentCondition>(this.data?.condition ?? 'good', {
      nonNullable: true,
    }),
    manufacturer: new FormControl(this.data?.manufacturer ?? '', { nonNullable: true }),
    model: new FormControl(this.data?.model ?? '', { nonNullable: true }),
    serialNumber: new FormControl(this.data?.serialNumber ?? '', { nonNullable: true }),
    purchaseDate: new FormControl(this.data?.purchaseDate ?? '', { nonNullable: true }),
    purchasePrice: new FormControl(shown(this.data?.purchasePrice), {
      nonNullable: true,
      validators: [decimalValidator(2)],
    }),
    homeWarehouseId: new FormControl<string | null>(this.data?.homeWarehouse?.id ?? null),
    storageLocation: new FormControl(this.data?.storageLocation ?? '', { nonNullable: true }),
    internalHourlyRate: new FormControl(shown(this.data?.internalHourlyRate), {
      nonNullable: true,
      validators: [decimalValidator(4)],
    }),
    internalDailyRate: new FormControl(shown(this.data?.internalDailyRate), {
      nonNullable: true,
      validators: [decimalValidator(4)],
    }),
    notes: new FormControl(this.data?.notes ?? '', { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<EquipmentDetail>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    const body = {
      internalCode: v.internalCode.trim(),
      name: v.name.trim(),
      categoryId: v.categoryId,
      condition: v.condition,
      manufacturer: v.manufacturer.trim() || null,
      model: v.model.trim() || null,
      serialNumber: v.serialNumber.trim() || null,
      purchaseDate: v.purchaseDate || null,
      purchasePrice: decimal(v.purchasePrice, 2),
      homeWarehouseId: v.homeWarehouseId,
      storageLocation: v.storageLocation.trim() || null,
      internalHourlyRate: decimal(v.internalHourlyRate, 4),
      internalDailyRate: decimal(v.internalDailyRate, 4),
      notes: v.notes.trim() || null,
    };
    this.state.run(() =>
      this.data
        ? this.api.update(this.data.id, { ...body, version: this.data.version })
        : this.api.create(body),
    );
  }
}
