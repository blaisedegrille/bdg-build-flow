import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import type { LaborCategory } from '@buildflow/contracts';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { MoneyPipe, parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CatalogApi } from '../data-access/catalog.api';
import { localToday } from './price-dialog';

export interface LaborCategoryDialogData {
  category: LaborCategory | null;
  /** May see and change hourly rates (cost-estimation.view-internal). */
  showRates: boolean;
}

const CODE = /^[\p{L}\p{N}][\p{L}\p{N}._\-/]*$/u;

@Component({
  selector: 'bf-labor-category-dialog',
  imports: [
    DatePipe,
    MoneyPipe,
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (category()) {
        <ng-container i18n>Munkanem</ng-container>
      } @else {
        <ng-container i18n>Új munkanem</ng-container>
      }
    </h2>
    <mat-dialog-content>
      <form [formGroup]="form" (ngSubmit)="save()" novalidate id="labor-form">
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Kód</mat-label>
            <input matInput formControlName="code" placeholder="BURK" />
            @if (form.controls.code.hasError('pattern')) {
              <mat-error i18n>Betű, szám, . _ - /</mat-error>
            } @else if (form.controls.code.hasError('server')) {
              <mat-error>{{ form.controls.code.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Megnevezés</mat-label>
            <input matInput formControlName="name" i18n-placeholder placeholder="pl. Burkoló" />
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Leírás</mat-label>
            <input matInput formControlName="description" />
          </mat-form-field>
          @if (category()) {
            <mat-slide-toggle formControlName="isActive" class="wide" i18n>Aktív</mat-slide-toggle>
          }
        </div>
      </form>

      @if (data.showRates && category(); as c) {
        <h3 i18n>Óradíjak</h3>
        <p class="note" i18n>
          A költségvetés a tétel felvételekor érvényes óradíjat másolja; később rögzített díj a régi
          költségvetéseket nem változtatja meg.
        </p>
        <table class="rates">
          @for (r of c.rates; track r.id) {
            <tr [class.current]="r.id === currentRateId(c)">
              <td>{{ r.validFrom | date: 'yyyy. MM. dd.' }}</td>
              <td class="num">{{ r.hourlyRate | bfMoney: r.currency }} / óra</td>
              <td class="secondary">{{ r.note }}</td>
              <td>
                <button
                  mat-icon-button
                  type="button"
                  (click)="removeRate(r.id)"
                  i18n-aria-label
                  aria-label="Törlés"
                >
                  <mat-icon svgIcon="delete" />
                </button>
              </td>
            </tr>
          } @empty {
            <tr>
              <td class="secondary" i18n>Még nincs óradíj.</td>
            </tr>
          }
        </table>
        <form [formGroup]="rateForm" (ngSubmit)="addRate()" class="grid" novalidate>
          <mat-form-field>
            <mat-label i18n>Új óradíj (nettó)</mat-label>
            <input matInput formControlName="hourlyRate" inputmode="decimal" />
            <span matTextSuffix>Ft</span>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Érvényes ettől</mat-label>
            <input matInput type="date" formControlName="validFrom" />
            @if (rateForm.controls.validFrom.hasError('server')) {
              <mat-error>{{ rateForm.controls.validFrom.getError('server') }}</mat-error>
            }
          </mat-form-field>
          @if (rateError()) {
            <p class="alert wide">{{ rateError() }}</p>
          }
          <div class="wide end">
            <button mat-stroked-button type="submit" [disabled]="rateForm.invalid" i18n>
              Díj rögzítése
            </button>
          </div>
        </form>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [mat-dialog-close]="changed()" i18n>Bezárás</button>
      <button mat-flat-button type="submit" form="labor-form" [disabled]="state.saving()" i18n>
        Mentés
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    DIALOG_STYLES,
    `
      h3 {
        margin: 16px 0 4px;
        font: var(--mat-sys-title-small);
      }
      .rates {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 8px;
      }
      .rates td {
        padding: 2px 8px 2px 0;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }
      .rates tr.current td {
        font-weight: 600;
      }
      .num {
        text-align: right;
        white-space: nowrap;
      }
      .end {
        display: flex;
        justify-content: flex-end;
      }
    `,
  ],
})
export class LaborCategoryDialog {
  protected readonly data = inject<LaborCategoryDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(CatalogApi);
  private readonly ref =
    inject<MatDialogRef<LaborCategoryDialog, LaborCategory | boolean>>(MatDialogRef);
  protected readonly category = signal(this.data.category);
  protected readonly changed = signal(false);
  protected readonly rateError = signal<string | null>(null);
  protected readonly today = localToday();

  protected readonly form = new FormGroup({
    code: new FormControl(this.data.category?.code ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(30), Validators.pattern(CODE)],
    }),
    name: new FormControl(this.data.category?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    description: new FormControl(this.data.category?.description ?? '', { nonNullable: true }),
    isActive: new FormControl(this.data.category?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly rateForm = new FormGroup({
    hourlyRate: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4)],
    }),
    validFrom: new FormControl(this.today, { nonNullable: true, validators: Validators.required }),
  });
  protected readonly state = new DialogSaveState<LaborCategory>(this.form, inject(MatDialogRef));

  /** Rates come newest first: the first one that has started is in force. */
  protected currentRateId(c: LaborCategory): string | null {
    return c.rates.find((r) => r.validFrom <= this.today)?.id ?? null;
  }

  protected save(): void {
    const v = this.form.getRawValue();
    const c = this.category();
    this.state.run(() =>
      this.api.saveLaborCategory(c?.id ?? null, {
        code: v.code.trim(),
        name: v.name.trim(),
        description: v.description.trim() || null,
        isActive: v.isActive,
        ...(c ? { version: c.version } : {}),
      }),
    );
  }

  protected addRate(): void {
    const c = this.category();
    if (!c || this.rateForm.invalid) return;
    const v = this.rateForm.getRawValue();
    this.rateError.set(null);
    this.api
      .addLaborRate(c.id, { hourlyRate: parseDecimalInput(v.hourlyRate)!, validFrom: v.validFrom })
      .subscribe({
        next: (updated) => {
          this.category.set(updated);
          this.changed.set(true);
          this.rateForm.reset({ hourlyRate: '', validFrom: this.today });
        },
        error: (error: unknown) => this.rateFail(error),
      });
  }

  protected removeRate(rateId: string): void {
    const c = this.category();
    if (!c) return;
    this.api.removeLaborRate(c.id, rateId).subscribe({
      next: (updated) => {
        this.category.set(updated);
        this.changed.set(true);
      },
      error: (error: unknown) => this.rateFail(error),
    });
  }

  private rateFail(error: unknown): void {
    const unmatched = applyFieldErrors(this.rateForm, problemOf(error));
    if (unmatched.length) this.rateError.set(unmatched.join(' '));
    else if (!problemOf(error)?.errors?.length) this.rateError.set(generalErrorMessage(error));
  }
}
