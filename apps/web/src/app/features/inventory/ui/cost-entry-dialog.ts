import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { COST_CATEGORIES, type CostCategory, type CostEntry } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { InventoryApi } from '../data-access/inventory.api';
import { COST_CATEGORY_LABELS } from './inventory-labels';

export interface CostEntryDialogData {
  projectId: string;
  phases: { id: string; name: string }[];
}

/** A signed (allowed negative) amount with a comma or point. */
const SIGNED_MONEY = /^-?\d{1,13}([.,]\d{1,2})?$/;

/**
 * A manual cost correction on a project. Costs from stock, work reports and invoices are
 * posted by their own modules; this is for what has no other home.
 */
@Component({
  selector: 'bf-cost-entry-dialog',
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
    <h2 mat-dialog-title i18n>Kézi költségtétel</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note" i18n>
          Negatív összeggel csökkenthető a költség. A tétel nem szerkeszthető, csak sztornózható.
        </p>
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Dátum</mat-label>
            <input matInput type="date" formControlName="costDate" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kategória</mat-label>
            <mat-select formControlName="category">
              @for (c of categories; track c) {
                <mat-option [value]="c">{{ categoryLabels[c] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Nettó összeg</mat-label>
            <input matInput formControlName="amountNet" inputmode="decimal" />
            <span matTextSuffix>Ft</span>
            @if (form.controls.amountNet.hasError('server')) {
              <mat-error>{{ form.controls.amountNet.getError('server') }}</mat-error>
            } @else if (form.controls.amountNet.invalid) {
              <mat-error i18n>Összeg, legfeljebb 2 tizedesjeggyel.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Munkafázis</mat-label>
            <mat-select formControlName="phaseId">
              <mat-option [value]="null" i18n>Nincs megadva</mat-option>
              @for (p of data.phases; track p.id) {
                <mat-option [value]="p.id">{{ p.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Leírás</mat-label>
            <input matInput formControlName="description" />
            @if (form.controls.description.invalid) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Rögzítés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class CostEntryDialog {
  protected readonly data = inject<CostEntryDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(InventoryApi);
  protected readonly categories = COST_CATEGORIES;
  protected readonly categoryLabels = COST_CATEGORY_LABELS;

  protected readonly form = new FormGroup({
    costDate: new FormControl(new Date().toLocaleDateString('sv-SE'), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    category: new FormControl<CostCategory>('other', { nonNullable: true }),
    amountNet: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(SIGNED_MONEY)],
    }),
    phaseId: new FormControl<string | null>(null),
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(500)],
    }),
  });
  protected readonly state = new DialogSaveState<CostEntry>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.manualCost(this.data.projectId, {
        costDate: v.costDate,
        category: v.category,
        amountNet: v.amountNet.replace(',', '.'),
        phaseId: v.phaseId,
        description: v.description.trim(),
      }),
    );
  }
}
