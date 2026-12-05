import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { VAT_KINDS, type VatKind, type VatRate } from '@buildflow/contracts';
import { SettingsApi } from '../data-access/settings.api';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { VAT_KIND_LABELS } from './reference-labels';

const ZERO_KINDS: VatKind[] = ['zero', 'exempt', 'reverse_charge'];

@Component({
  selector: 'bf-vat-rate-dialog',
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
      @if (rate) {
        <ng-container i18n>ÁFA-kulcs szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új ÁFA-kulcs</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (rate) {
          <p class="note" i18n>
            A kulcs mértéke és fajtája nem módosítható, mert a kiállított dokumentumok erre
            hivatkoznak. Új mértékhez vegyél fel új kulcsot.
          </p>
        }
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Megnevezés</mat-label>
            <input matInput formControlName="label" i18n-placeholder placeholder="pl. 27% ÁFA" />
            @if (form.controls.label.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kód</mat-label>
            <input matInput formControlName="code" placeholder="27" />
            @if (form.controls.code.hasError('pattern')) {
              <mat-error i18n>Nagybetű, szám, _ (max. 10).</mat-error>
            } @else if (form.controls.code.hasError('server')) {
              <mat-error>{{ form.controls.code.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Fajta</mat-label>
            <mat-select formControlName="kind" (selectionChange)="onKind()">
              @for (k of kinds; track k) {
                <mat-option [value]="k">{{ kindLabels[k] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Mérték (%)</mat-label>
            <input matInput formControlName="ratePercent" inputmode="decimal" />
            @if (form.controls.ratePercent.hasError('pattern')) {
              <mat-error i18n>Szám 0 és 100 között.</mat-error>
            } @else if (form.controls.ratePercent.hasError('server')) {
              <mat-error>{{ form.controls.ratePercent.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Érvényes ettől</mat-label>
            <input matInput type="date" formControlName="validFrom" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Érvényes eddig</mat-label>
            <input matInput type="date" formControlName="validTo" />
            @if (form.controls.validTo.hasError('server')) {
              <mat-error>{{ form.controls.validTo.getError('server') }}</mat-error>
            }
          </mat-form-field>
          @if (rate) {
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
export class VatRateDialog {
  protected readonly rate = inject<VatRate | null>(MAT_DIALOG_DATA);
  private readonly api = inject(SettingsApi);
  protected readonly kinds = VAT_KINDS;
  protected readonly kindLabels = VAT_KIND_LABELS;

  protected readonly form = new FormGroup({
    code: new FormControl(
      { value: this.rate?.code ?? '', disabled: !!this.rate },
      {
        nonNullable: true,
        validators: [Validators.required, Validators.pattern(/^[A-Z0-9_]{1,10}$/)],
      },
    ),
    label: new FormControl(this.rate?.label ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    kind: new FormControl<VatKind>(
      { value: this.rate?.kind ?? 'standard', disabled: !!this.rate },
      { nonNullable: true },
    ),
    ratePercent: new FormControl(
      { value: this.rate ? String(Number(this.rate.ratePercent)) : '', disabled: !!this.rate },
      {
        nonNullable: true,
        validators: [Validators.required, Validators.pattern(/^(100|\d{1,2})([.,]\d{1,4})?$/)],
      },
    ),
    validFrom: new FormControl(this.rate?.validFrom ?? '', { nonNullable: true }),
    validTo: new FormControl(this.rate?.validTo ?? '', { nonNullable: true }),
    isActive: new FormControl(this.rate?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<VatRate>(this.form, inject(MatDialogRef));

  protected onKind(): void {
    if (ZERO_KINDS.includes(this.form.controls.kind.value))
      this.form.controls.ratePercent.setValue('0');
  }

  protected save(): void {
    const v = this.form.getRawValue();
    const validFrom = v.validFrom || null;
    const validTo = v.validTo || null;
    this.state.run(() =>
      this.rate
        ? this.api.updateVatRate(this.rate.id, {
            version: this.rate.version,
            label: v.label,
            validFrom,
            validTo,
            isActive: v.isActive,
          })
        : this.api.createVatRate({
            code: v.code,
            label: v.label,
            kind: v.kind,
            ratePercent: v.ratePercent.replace(',', '.'),
            validFrom,
            validTo,
          }),
    );
  }
}
