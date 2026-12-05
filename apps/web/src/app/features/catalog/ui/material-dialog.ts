import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import type { Material } from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { SettingsApi } from '../../settings/data-access/settings.api';
import { CatalogApi } from '../data-access/catalog.api';
import { SupplierPicker, type SupplierRef } from './supplier-picker';
import { treeOptions } from './tree-options';

const decimal = (value: string | null | undefined, validators = [decimalValidator(4)]) =>
  new FormControl(decimalToInput(value ?? ''), { nonNullable: true, validators });

/** Creates or edits a material. A changed price becomes a new row in the price history. */
@Component({
  selector: 'bf-material-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    SupplierPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (material) {
        <ng-container i18n>Anyag szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új anyag</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Cikkszám</mat-label>
            <input matInput formControlName="sku" placeholder="RAG-C2TE-25" />
            @if (form.controls.sku.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            } @else if (form.controls.sku.hasError('server')) {
              <mat-error>{{ form.controls.sku.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Mértékegység</mat-label>
            <mat-select formControlName="unitId">
              @for (u of units(); track u.id) {
                <mat-option [value]="u.id">{{ u.name }} ({{ u.symbol }})</mat-option>
              }
            </mat-select>
            @if (form.controls.unitId.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megnevezés</mat-label>
            <input
              matInput
              formControlName="name"
              i18n-placeholder
              placeholder="pl. Csemperagasztó C2TE, 25 kg"
            />
            @if (form.controls.name.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Kategória</mat-label>
            <mat-select formControlName="categoryId">
              <mat-option [value]="null" i18n>Nincs</mat-option>
              @for (o of categoryOptions(); track o.node.id) {
                <mat-option [value]="o.node.id">{{ o.path }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Beszerzési ár (nettó)</mat-label>
            <input matInput formControlName="purchasePrice" inputmode="decimal" />
            <span matTextSuffix>Ft</span>
            @if (form.controls.purchasePrice.invalid) {
              <mat-error i18n>Szám, legfeljebb 4 tizedes.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Eladási ár (nettó)</mat-label>
            <input matInput formControlName="sellingPrice" inputmode="decimal" />
            <span matTextSuffix>Ft</span>
            @if (form.controls.sellingPrice.invalid) {
              <mat-error i18n>Szám, legfeljebb 4 tizedes.</mat-error>
            }
          </mat-form-field>
          @if (material) {
            <p class="note wide" i18n>
              Módosított ár új bejegyzésként kerül az ártörténetbe; a régi költségvetések nem
              változnak.
            </p>
          }
          <bf-supplier-picker
            class="wide"
            [control]="form.controls.defaultSupplier"
            i18n-label
            label="Alapértelmezett szállító"
          />
          <mat-form-field>
            <mat-label i18n>Minimum készlet</mat-label>
            <input matInput formControlName="minStockLevel" inputmode="decimal" />
          </mat-form-field>
          <mat-slide-toggle formControlName="isStockTracked" i18n
            >Készleten tartott</mat-slide-toggle
          >
          <mat-form-field class="wide">
            <mat-label i18n>Leírás</mat-label>
            <textarea matInput formControlName="description" rows="2"></textarea>
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <textarea matInput formControlName="notes" rows="2"></textarea>
          </mat-form-field>
          @if (material) {
            <mat-slide-toggle formControlName="isActive" class="wide" i18n>Aktív</mat-slide-toggle>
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
export class MaterialDialog {
  protected readonly material = inject<Material | null>(MAT_DIALOG_DATA);
  private readonly api = inject(CatalogApi);
  protected readonly units = toSignal(
    inject(SettingsApi)
      .units()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  private readonly categories = toSignal(
    this.api.materialCategories().pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  protected readonly categoryOptions = computed(() => treeOptions(this.categories()));

  protected readonly form = new FormGroup({
    sku: new FormControl(this.material?.sku ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50)],
    }),
    name: new FormControl(this.material?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
    unitId: new FormControl(this.material?.unitId ?? '', {
      nonNullable: true,
      validators: Validators.required,
    }),
    categoryId: new FormControl<string | null>(this.material?.category?.id ?? null),
    purchasePrice: decimal(this.material?.currentPurchasePrice),
    sellingPrice: decimal(this.material?.defaultSellingPrice),
    defaultSupplier: new FormControl<SupplierRef | null>(this.material?.defaultSupplier ?? null),
    minStockLevel: decimal(this.material?.minStockLevel),
    isStockTracked: new FormControl(this.material?.isStockTracked ?? true, { nonNullable: true }),
    description: new FormControl(this.material?.description ?? '', { nonNullable: true }),
    notes: new FormControl(this.material?.notes ?? '', { nonNullable: true }),
    isActive: new FormControl(this.material?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<Material>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    const price = (text: string): string | null => (text.trim() ? parseDecimalInput(text) : null);
    const body = {
      sku: v.sku.trim(),
      name: v.name.trim(),
      unitId: v.unitId,
      categoryId: v.categoryId,
      defaultSupplierId: v.defaultSupplier?.id ?? null,
      minStockLevel: price(v.minStockLevel),
      isStockTracked: v.isStockTracked,
      description: v.description.trim() || null,
      notes: v.notes.trim() || null,
      purchasePrice: price(v.purchasePrice),
      sellingPrice: price(v.sellingPrice),
    };
    this.state.run(() =>
      this.material
        ? this.api.updateMaterial(this.material.id, {
            ...body,
            version: this.material.version,
            isActive: v.isActive,
          })
        : this.api.createMaterial(body),
    );
  }
}
