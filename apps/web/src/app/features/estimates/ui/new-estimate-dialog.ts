import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { CostEstimate } from '@buildflow/contracts';
import { catchError, debounceTime, distinctUntilChanged, map, of } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CustomersApi } from '../../customers/data-access/customers.api';
import { ProjectsApi } from '../../projects/data-access/projects.api';
import { EstimatesApi } from '../data-access/estimates.api';

interface Ref {
  id: string;
  name: string;
}

export interface NewEstimateData {
  customer?: Ref;
  project?: { id: string; projectNo: string; name: string };
}

/** Creates an estimate; customer and project are optional (an estimate may come first). */
@Component({
  selector: 'bf-new-estimate-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatAutocompleteModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Új költségvetés</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Megnevezés</mat-label>
            <input
              matInput
              formControlName="name"
              i18n-placeholder
              placeholder="pl. Fürdőszoba felújítás"
            />
            @if (form.controls.name.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Ügyfél (nem kötelező)</mat-label>
            <input
              matInput
              [formControl]="customerSearch"
              [matAutocomplete]="customerAuto"
              [readonly]="!!data.customer || !!data.project"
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
          </mat-form-field>
          @if (customer() || data.project) {
            <mat-form-field class="wide">
              <mat-label i18n>Projekt</mat-label>
              <mat-select formControlName="projectId">
                <mat-option [value]="null" i18n>Projekt nélkül</mat-option>
                @if (data.project) {
                  <mat-option [value]="data.project.id"
                    >{{ data.project.projectNo }} · {{ data.project.name }}</mat-option
                  >
                }
                @for (p of projects.value() ?? []; track p.id) {
                  <mat-option [value]="p.id">{{ p.projectNo }} · {{ p.name }}</mat-option>
                }
              </mat-select>
              @if (form.controls.projectId.hasError('server')) {
                <mat-error>{{ form.controls.projectId.getError('server') }}</mat-error>
              }
            </mat-form-field>
          }
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Létrehozás</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class NewEstimateDialog {
  protected readonly data = inject<NewEstimateData>(MAT_DIALOG_DATA);
  private readonly api = inject(EstimatesApi);
  private readonly customersApi = inject(CustomersApi);
  private readonly projectsApi = inject(ProjectsApi);

  protected readonly customer = signal<Ref | null>(this.data.customer ?? null);
  protected readonly customerSearch = new FormControl(this.data.customer?.name ?? '', {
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
    params: () => (this.data.project ? null : (this.customer()?.id ?? null)),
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
    name: new FormControl(this.data.project?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
    projectId: new FormControl<string | null>(this.data.project?.id ?? null),
  });
  protected readonly state = new DialogSaveState<CostEstimate>(this.form, inject(MatDialogRef));

  constructor() {
    if (this.data.project) this.form.controls.projectId.disable();
  }

  protected readonly display = (c: Ref | string | null): string =>
    typeof c === 'string' ? c : (c?.name ?? '');

  protected chooseCustomer(c: Ref): void {
    this.customer.set({ id: c.id, name: c.name });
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
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.create({
        name: v.name.trim(),
        customerId: this.customer()?.id ?? null,
        projectId: v.projectId,
      }),
    );
  }
}
