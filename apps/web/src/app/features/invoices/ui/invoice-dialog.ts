import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { INVOICE_KINDS, type Invoice, type InvoiceKind } from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { ProjectPicker, type ProjectRef } from '../../projects/ui/project-picker';
import { SettingsApi } from '../../settings/data-access/settings.api';
import { InvoicesApi } from '../data-access/invoices.api';
import { INVOICE_KIND_LABELS } from './invoice-labels';

export interface InvoiceDialogData {
  invoice: Invoice | null;
  /** Preset project when recording from a project page. */
  project?: ProjectRef | null;
}

const addDays = (date: string, days: number): string => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('sv-SE');
};

/**
 * Records an invoice issued in the invoicing program: its number, dates and net amount;
 * the server computes VAT and gross.
 */
@Component({
  selector: 'bf-invoice-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ProjectPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ data.invoice ? editTitle : newTitle }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="note" i18n>
          A számlát a számlázóprogramban állítsd ki, itt csak nyilvántartjuk a projekthez.
        </p>
        <bf-project-picker [control]="form.controls.project" />
        <div class="grid">
          <mat-form-field>
            <mat-label i18n>Számlaszám</mat-label>
            <input matInput formControlName="invoiceNumber" />
            @if (form.controls.invoiceNumber.hasError('server')) {
              <mat-error>{{ form.controls.invoiceNumber.getError('server') }}</mat-error>
            } @else if (form.controls.invoiceNumber.invalid) {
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
            <mat-label i18n>Kelt</mat-label>
            <input matInput type="date" formControlName="issueDate" />
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Fizetési határidő</mat-label>
            <input matInput type="date" formControlName="dueDate" />
            @if (form.controls.dueDate.hasError('server')) {
              <mat-error>{{ form.controls.dueDate.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Nettó összeg</mat-label>
            <input matInput inputmode="decimal" formControlName="net" />
            @if (form.controls.net.invalid) {
              <mat-error i18n>Összeg, legfeljebb 2 tizedes.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>ÁFA</mat-label>
            <mat-select formControlName="vatRateId">
              @for (v of vatRates(); track v.id) {
                <mat-option [value]="v.id">{{ v.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Teljesítés</mat-label>
            <input matInput type="date" formControlName="fulfilmentDate" />
          </mat-form-field>
        </div>
        <mat-form-field class="full">
          <mat-label i18n>Megjegyzés</mat-label>
          <input matInput formControlName="description" />
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Mentés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0 12px;
      }
      .full,
      bf-project-picker {
        width: 100%;
      }
      @media (max-width: 599.98px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
})
export class InvoiceDialog {
  protected readonly data = inject<InvoiceDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesApi);
  protected readonly newTitle = $localize`Számla rögzítése`;
  protected readonly editTitle = $localize`Számla javítása`;
  protected readonly kinds = INVOICE_KINDS;
  protected readonly kindLabels = INVOICE_KIND_LABELS;
  protected readonly vatRates = toSignal(
    inject(SettingsApi)
      .vatRates()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );

  private readonly today = new Date().toLocaleDateString('sv-SE');
  protected readonly form = new FormGroup({
    project: new FormControl<ProjectRef | null>(
      this.data.invoice?.project ?? this.data.project ?? null,
      Validators.required,
    ),
    invoiceNumber: new FormControl(this.data.invoice?.invoiceNumber ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    kind: new FormControl<InvoiceKind>(this.data.invoice?.kind ?? 'partial', { nonNullable: true }),
    issueDate: new FormControl(this.data.invoice?.issueDate ?? this.today, {
      nonNullable: true,
      validators: Validators.required,
    }),
    dueDate: new FormControl(this.data.invoice?.dueDate ?? addDays(this.today, 8), {
      nonNullable: true,
      validators: Validators.required,
    }),
    fulfilmentDate: new FormControl(this.data.invoice?.fulfilmentDate ?? '', { nonNullable: true }),
    net: new FormControl(decimalToInput(this.data.invoice?.net), {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(2)],
    }),
    vatRateId: new FormControl(this.data.invoice?.vatRate.id ?? '', {
      nonNullable: true,
      validators: Validators.required,
    }),
    description: new FormControl(this.data.invoice?.description ?? '', {
      nonNullable: true,
      validators: Validators.maxLength(2000),
    }),
  });
  protected readonly state = new DialogSaveState<Invoice>(this.form, inject(MatDialogRef));

  constructor() {
    if (!this.data.invoice) {
      // Default VAT: the standard rate, once the list is in.
      inject(SettingsApi)
        .vatRates()
        .pipe(catchError(() => of([])))
        .subscribe((rates) => {
          if (!this.form.controls.vatRateId.value) {
            const standard = rates.find((r) => r.kind === 'standard' && r.isActive);
            if (standard) this.form.controls.vatRateId.setValue(standard.id);
          }
        });
    }
  }

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.save(this.data.invoice?.id ?? null, {
        projectId: v.project?.id ?? '',
        invoiceNumber: v.invoiceNumber.trim(),
        kind: v.kind,
        issueDate: v.issueDate,
        dueDate: v.dueDate,
        fulfilmentDate: v.fulfilmentDate || null,
        net: parseDecimalInput(v.net, 2) ?? v.net,
        vatRateId: v.vatRateId,
        description: v.description.trim() || null,
        ...(this.data.invoice ? { version: this.data.invoice.version } : {}),
      }),
    );
  }
}
