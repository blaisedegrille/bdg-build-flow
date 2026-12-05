import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type {
  CostEstimate,
  Quotation,
  QuotationDetailLevel,
  QuotationKind,
} from '@buildflow/contracts';
import { catchError, debounceTime, distinctUntilChanged, map, of } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { MoneyPipe } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CustomersApi } from '../../customers/data-access/customers.api';
import { ProjectsApi } from '../../projects/data-access/projects.api';
import { EstimatesApi } from '../data-access/estimates.api';

interface Ref {
  id: string;
  name: string;
}

/**
 * W2 "Generate quotation": level of detail, kind and parties. Overhead and profit are already
 * spread over the lines, so the quotation's net total equals the estimate's net price.
 */
@Component({
  selector: 'bf-generate-quotation-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatAutocompleteModule,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Ajánlat készítése</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="hint" i18n>
          Az ajánlat nettó összege
          {{ e.revision.netPrice | bfMoney: e.revision.currency }} lesz. A rezsi, a kockázat és a
          nyereség a sorok között oszlik el, közvetlen költségük arányában.
        </p>
        <div class="grid">
          <div class="wide">
            <span class="label" i18n>Részletezés</span>
            <mat-button-toggle-group
              formControlName="detail"
              [hideSingleSelectionIndicator]="true"
              i18n-aria-label
              aria-label="Részletezés"
            >
              <mat-button-toggle value="sections" i18n>Fejezetenként</mat-button-toggle>
              <mat-button-toggle value="items" i18n>Tételenként</mat-button-toggle>
              <mat-button-toggle value="lump_sum" i18n>Egy összegben</mat-button-toggle>
            </mat-button-toggle-group>
          </div>
          <mat-form-field class="wide">
            <mat-label i18n>Ajánlat címe</mat-label>
            <input matInput formControlName="title" />
            @if (form.controls.title.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Fajta</mat-label>
            <mat-select formControlName="kind">
              <mat-option value="original" i18n>Alapajánlat</mat-option>
              <mat-option value="change_order" i18n>Pótmunka</mat-option>
              <mat-option value="reduction" i18n>Elmaradó munka</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Ügyfél</mat-label>
            <input
              matInput
              [formControl]="customerSearch"
              [matAutocomplete]="customerAuto"
              [readonly]="!!e.customer"
              (input)="customerInput()"
              i18n-placeholder
              placeholder="Kezdd el gépelni a nevét"
            />
            <mat-autocomplete
              #customerAuto="matAutocomplete"
              [displayWith]="display"
              (optionSelected)="chooseCustomer($event.option.value)"
            >
              @for (c of customerOptions.value() ?? []; track c.id) {
                <mat-option [value]="c">{{ c.name }}</mat-option>
              }
            </mat-autocomplete>
            @if (customerError()) {
              <mat-hint class="error">{{ customerError() }}</mat-hint>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Projekt</mat-label>
            <mat-select formControlName="projectId">
              <mat-option [value]="null" i18n>Projekt nélkül (elfogadáskor létrejön)</mat-option>
              @if (e.project) {
                <mat-option [value]="e.project.id"
                  >{{ e.project.projectNo }} · {{ e.project.name }}</mat-option
                >
              }
              @for (p of projects.value() ?? []; track p.id) {
                @if (p.id !== e.project?.id) {
                  <mat-option [value]="p.id">{{ p.projectNo }} · {{ p.name }}</mat-option>
                }
              }
            </mat-select>
            @if (form.controls.projectId.hasError('server')) {
              <mat-error>{{ form.controls.projectId.getError('server') }}</mat-error>
            } @else if (form.controls.kind.value !== 'original') {
              <mat-hint i18n>Pótmunka és elmaradó munka csak projekthez tartozhat.</mat-hint>
            }
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>
          Ajánlat létrehozása
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .hint {
        margin: 0 0 16px;
        color: var(--mat-sys-on-surface-variant);
        font: var(--mat-sys-body-medium);
      }
      .label {
        display: block;
        margin-bottom: 6px;
        color: var(--mat-sys-on-surface-variant);
        font: var(--mat-sys-label-medium);
      }
      .error {
        color: var(--mat-sys-error);
      }
    `,
  ],
})
export class GenerateQuotationDialog {
  protected readonly e = inject<CostEstimate>(MAT_DIALOG_DATA);
  private readonly api = inject(EstimatesApi);
  private readonly customersApi = inject(CustomersApi);
  private readonly projectsApi = inject(ProjectsApi);

  protected readonly customer = signal<Ref | null>(this.e.customer);
  protected readonly customerError = signal<string | null>(null);
  protected readonly customerSearch = new FormControl(this.e.customer?.name ?? '', {
    nonNullable: true,
  });
  private readonly term = toSignal(
    this.customerSearch.valueChanges.pipe(debounceTime(250), distinctUntilChanged()),
    { initialValue: '' },
  );
  protected readonly customerOptions = rxResource({
    params: () => this.term(),
    stream: ({ params }) =>
      params.trim().length < 2 || params === this.customer()?.name
        ? of([])
        : this.customersApi.search(params.trim()).pipe(catchError(() => of([]))),
  });
  protected readonly projects = rxResource({
    params: () => this.customer()?.id ?? null,
    stream: ({ params }) =>
      params
        ? this.projectsApi
            .list({ page: 1, pageSize: 100, sort: '-updatedAt', filters: { customerId: params } })
            .pipe(
              map((r) => r.data),
              catchError(() => of([])),
            )
        : of([]),
  });

  protected readonly form = new FormGroup({
    detail: new FormControl<QuotationDetailLevel>('sections', { nonNullable: true }),
    title: new FormControl(this.e.name, {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    kind: new FormControl<QuotationKind>('original', {
      nonNullable: true,
    }),
    projectId: new FormControl<string | null>(this.e.project?.id ?? null),
  });
  protected readonly state = new DialogSaveState<Quotation>(this.form, inject(MatDialogRef));

  protected readonly display = (c: Ref | string | null): string =>
    typeof c === 'string' ? c : (c?.name ?? '');

  protected chooseCustomer(c: Ref): void {
    this.customer.set({ id: c.id, name: c.name });
    this.customerError.set(null);
    this.customerSearch.setValue(c.name, { emitEvent: false });
    this.form.controls.projectId.setValue(null);
  }

  protected customerInput(): void {
    if (this.customer() && this.customerSearch.value !== this.customer()?.name) {
      this.customer.set(null);
      this.form.controls.projectId.setValue(null);
    }
  }

  protected save(): void {
    const customer = this.customer();
    if (!customer) {
      this.customerError.set($localize`Válaszd ki az ügyfelet.`);
      return;
    }
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.generateQuotation(
        this.e.id,
        {
          detail: v.detail,
          kind: v.kind,
          title: v.title.trim(),
          customerId: customer.id,
          projectId: v.projectId,
        },
        this.e.revision.id,
      ),
    );
  }
}
