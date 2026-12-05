import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  ADDITION_BASES,
  ADDITION_KINDS,
  type AdditionBase,
  type AdditionKind,
  type AdditionMethod,
  type CostAdditionInput,
  type CostEstimate,
} from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { EstimatesApi } from '../data-access/estimates.api';
import { ADDITION_BASE_LABELS, ADDITION_KIND_LABELS } from './estimate-labels';

type AdditionForm = FormGroup<{
  kind: FormControl<AdditionKind>;
  label: FormControl<string>;
  method: FormControl<AdditionMethod>;
  base: FormControl<AdditionBase>;
  percent: FormControl<string>;
  fixedAmount: FormControl<string>;
}>;

function additionForm(a: Partial<CostAdditionInput>): AdditionForm {
  return new FormGroup({
    kind: new FormControl<AdditionKind>(a.kind ?? 'overhead', { nonNullable: true }),
    label: new FormControl(a.label ?? '', { nonNullable: true }),
    method: new FormControl<AdditionMethod>(a.method ?? 'percent', { nonNullable: true }),
    base: new FormControl<AdditionBase>(a.base ?? 'direct', { nonNullable: true }),
    percent: new FormControl(decimalToInput(a.percent ?? ''), {
      nonNullable: true,
      validators: decimalValidator(4),
    }),
    fixedAmount: new FormControl(decimalToInput(a.fixedAmount ?? ''), {
      nonNullable: true,
      validators: decimalValidator(2),
    }),
  });
}

/** Overhead, risk, profit and other additions, applied in this order. */
@Component({
  selector: 'bf-additions-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Rezsi, kockázat és nyereség</h2>
    <mat-dialog-content>
      <p class="note" i18n>
        A sorok sorrendben számítódnak. A „halmozott összeg” alap a közvetlen költség és az előző
        sorok összege, így pl. a nyereség a rezsit is tartalmazó önköltségre számolható.
      </p>
      @if (state.error()) {
        <p class="alert" role="alert">{{ state.error() }}</p>
      }
      <form [formGroup]="form" novalidate>
        @for (g of rows.controls; track g; let i = $index) {
          <div class="row" [formGroup]="g">
            <mat-form-field subscriptSizing="dynamic">
              <mat-label i18n>Fajta</mat-label>
              <mat-select formControlName="kind">
                @for (k of kinds; track k) {
                  <mat-option [value]="k">{{ kindLabels[k] }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field subscriptSizing="dynamic">
              <mat-label i18n>Megnevezés</mat-label>
              <input
                matInput
                formControlName="label"
                [placeholder]="kindLabels[g.controls.kind.value]"
              />
            </mat-form-field>
            <mat-form-field subscriptSizing="dynamic">
              <mat-label i18n>Módszer</mat-label>
              <mat-select formControlName="method">
                <mat-option value="percent" i18n>Százalék</mat-option>
                <mat-option value="fixed" i18n>Fix összeg</mat-option>
              </mat-select>
            </mat-form-field>
            @if (g.controls.method.value === 'percent') {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label i18n>Mérték</mat-label>
                <input matInput formControlName="percent" inputmode="decimal" />
                <span matTextSuffix>%</span>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label i18n>Alap</mat-label>
                <mat-select formControlName="base">
                  @for (b of bases; track b) {
                    <mat-option [value]="b">{{ baseLabels[b] }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            } @else {
              <mat-form-field subscriptSizing="dynamic" class="fixed">
                <mat-label i18n>Összeg</mat-label>
                <input matInput formControlName="fixedAmount" inputmode="decimal" />
                <span matTextSuffix>Ft</span>
              </mat-form-field>
            }
            <div class="tools">
              <button
                mat-icon-button
                type="button"
                [disabled]="i === 0"
                (click)="move(i, -1)"
                i18n-aria-label
                aria-label="Feljebb"
              >
                <mat-icon svgIcon="arrow_upward" />
              </button>
              <button
                mat-icon-button
                type="button"
                (click)="rows.removeAt(i)"
                i18n-aria-label
                aria-label="Sor törlése"
              >
                <mat-icon svgIcon="delete" />
              </button>
            </div>
          </div>
        }
      </form>
      <div class="add">
        <button mat-button type="button" (click)="rows.push(row({}))">
          <mat-icon svgIcon="add" /><ng-container i18n>Sor</ng-container>
        </button>
        @if (rows.length === 0) {
          <button mat-button type="button" (click)="defaults()" i18n>
            Szokásos: rezsi 10%, kockázat 3%, nyereség 15%
          </button>
        }
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
      <button mat-flat-button type="button" (click)="save()" [disabled]="state.saving()" i18n>
        Mentés
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .note {
      margin: 0 0 12px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .alert {
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)) 88px;
      gap: 8px;
      align-items: center;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .row mat-form-field {
      width: 100%;
    }
    .tools {
      display: flex;
    }
    .add {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding-top: 8px;
    }
  `,
})
export class AdditionsDialog {
  private readonly estimate = inject<CostEstimate>(MAT_DIALOG_DATA);
  private readonly api = inject(EstimatesApi);
  protected readonly kinds = ADDITION_KINDS;
  protected readonly bases = ADDITION_BASES;
  protected readonly kindLabels = ADDITION_KIND_LABELS;
  protected readonly baseLabels = ADDITION_BASE_LABELS;
  protected readonly row = additionForm;

  protected readonly form = new FormGroup({
    additions: new FormArray<AdditionForm>(
      this.estimate.revision.additions.map((a) =>
        additionForm({
          ...a,
          // A label equal to the default is shown as the placeholder instead.
          label: a.label === ADDITION_KIND_LABELS[a.kind] ? '' : a.label,
        }),
      ),
    ),
  });
  protected readonly state = new DialogSaveState<CostEstimate>(this.form, inject(MatDialogRef));

  protected get rows(): FormArray<AdditionForm> {
    return this.form.controls.additions;
  }

  protected defaults(): void {
    this.rows.push(additionForm({ kind: 'overhead', percent: '10', base: 'direct' }));
    this.rows.push(additionForm({ kind: 'risk', percent: '3', base: 'running_total' }));
    this.rows.push(additionForm({ kind: 'profit', percent: '15', base: 'running_total' }));
  }

  protected move(index: number, delta: -1 | 1): void {
    const control = this.rows.at(index);
    this.rows.removeAt(index);
    this.rows.insert(index + delta, control);
  }

  protected save(): void {
    const additions = this.rows.getRawValue().map((a): CostAdditionInput => ({
      kind: a.kind,
      label: a.label.trim() || null,
      method: a.method,
      ...(a.method === 'percent'
        ? { base: a.base, percent: parseDecimalInput(a.percent) ?? null }
        : { fixedAmount: parseDecimalInput(a.fixedAmount) ?? null }),
    }));
    this.state.run(() =>
      this.api.saveAdditions(this.estimate.id, {
        version: this.estimate.revision.version,
        additions,
      }),
    );
  }
}
