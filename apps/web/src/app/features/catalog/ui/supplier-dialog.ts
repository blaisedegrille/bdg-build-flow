import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { SUPPLIER_KINDS, type Supplier, type SupplierKind } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CatalogApi } from '../data-access/catalog.api';
import { SUPPLIER_KIND_LABELS } from './catalog-labels';

const text = (value: string | null | undefined, max: number) =>
  new FormControl(value ?? '', { nonNullable: true, validators: [Validators.maxLength(max)] });

@Component({
  selector: 'bf-supplier-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (supplier) {
        <ng-container i18n>Szállító szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új szállító</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Név</mat-label>
            <input matInput formControlName="name" />
            @if (form.controls.name.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Típus</mat-label>
            <mat-select formControlName="kind">
              @for (k of kinds; track k) {
                <mat-option [value]="k">{{ kindLabels[k] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Adószám</mat-label>
            <input matInput formControlName="taxNumber" placeholder="12345678-2-41" />
            @if (form.controls.taxNumber.hasError('server')) {
              <mat-error>{{ form.controls.taxNumber.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kapcsolattartó</mat-label>
            <input matInput formControlName="contactName" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Telefon</mat-label>
            <input matInput formControlName="phone" type="tel" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>E-mail</mat-label>
            <input matInput formControlName="email" type="email" />
            @if (form.controls.email.hasError('email')) {
              <mat-error i18n>Érvénytelen e-mail-cím.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Weboldal</mat-label>
            <input matInput formControlName="website" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Irányítószám</mat-label>
            <input matInput formControlName="postalCode" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Település</mat-label>
            <input matInput formControlName="city" />
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Utca, házszám</mat-label>
            <input matInput formControlName="street" />
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megjegyzés</mat-label>
            <textarea matInput formControlName="notes" rows="3"></textarea>
          </mat-form-field>
          @if (supplier) {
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
export class SupplierDialog {
  protected readonly supplier = inject<Supplier | null>(MAT_DIALOG_DATA);
  private readonly api = inject(CatalogApi);
  protected readonly kinds = SUPPLIER_KINDS;
  protected readonly kindLabels = SUPPLIER_KIND_LABELS;

  protected readonly form = new FormGroup({
    name: new FormControl(this.supplier?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    kind: new FormControl<SupplierKind>(this.supplier?.kind ?? 'supplier', { nonNullable: true }),
    taxNumber: text(this.supplier?.taxNumber, 30),
    contactName: text(this.supplier?.contactName, 200),
    email: new FormControl(this.supplier?.email ?? '', {
      nonNullable: true,
      validators: [Validators.email, Validators.maxLength(254)],
    }),
    phone: text(this.supplier?.phone, 50),
    website: text(this.supplier?.website, 300),
    postalCode: text(this.supplier?.address.postalCode, 20),
    city: text(this.supplier?.address.city, 100),
    street: text(this.supplier?.address.street, 200),
    notes: text(this.supplier?.notes, 10_000),
    isActive: new FormControl(this.supplier?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<Supplier>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    const body = {
      name: v.name.trim(),
      kind: v.kind,
      taxNumber: v.taxNumber || null,
      contactName: v.contactName || null,
      email: v.email || null,
      phone: v.phone || null,
      website: v.website || null,
      address: {
        postalCode: v.postalCode || null,
        city: v.city || null,
        street: v.street || null,
        country: this.supplier?.address.country ?? 'HU',
      },
      notes: v.notes || null,
    };
    this.state.run(() =>
      this.supplier
        ? this.api.updateSupplier(this.supplier.id, {
            ...body,
            version: this.supplier.version,
            isActive: v.isActive,
          })
        : this.api.createSupplier(body),
    );
  }
}
