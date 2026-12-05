import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  ADJUSTMENT_REASONS,
  type AdjustmentReason,
  type AdjustmentType,
  type MovementBatch,
} from '@buildflow/contracts';
import { type Observable, catchError, debounceTime, distinctUntilChanged, map, of } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { parseDecimalInput } from '../../../shared/format/decimal';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { MaterialPicker, type MaterialRef } from '../../catalog/ui/material-picker';
import { SupplierPicker, type SupplierRef } from '../../catalog/ui/supplier-picker';
import { ProjectsApi } from '../../projects/data-access/projects.api';
import { InventoryApi } from '../data-access/inventory.api';
import { ADJUSTMENT_REASON_LABELS } from './inventory-labels';

export type MovementMode = 'receipt' | 'issue' | 'return' | 'transfer' | 'adjust';

interface ProjectRef {
  id: string;
  projectNo: string;
  name: string;
}

export interface MovementDialogData {
  mode: MovementMode;
  warehouseId?: string;
  project?: ProjectRef;
  phaseId?: string | null;
  lines?: { material: MaterialRef; quantity?: string }[];
}

type LineForm = FormGroup<{
  material: FormControl<MaterialRef | null>;
  quantity: FormControl<string>;
  unitCost: FormControl<string>;
}>;

const TITLES: Record<MovementMode, string> = {
  receipt: $localize`Bevételezés`,
  issue: $localize`Anyagkiadás projektre`,
  return: $localize`Visszavét projektről`,
  transfer: $localize`Áthelyezés raktárak között`,
  adjust: $localize`Készletkorrekció`,
};

/**
 * Records a stock movement with one or more lines. The server values it at weighted
 * average cost; receipts and opening stock carry their own unit cost.
 */
@Component({
  selector: 'bf-movement-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatAutocompleteModule,
    MaterialPicker,
    SupplierPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ title }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          @if (mode === 'transfer') {
            <mat-form-field>
              <mat-label i18n>Honnan</mat-label>
              <mat-select formControlName="warehouseId">
                @for (w of warehouses.value() ?? []; track w.id) {
                  <mat-option [value]="w.id">{{ w.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field>
              <mat-label i18n>Hova</mat-label>
              <mat-select formControlName="toWarehouseId">
                @for (w of warehouses.value() ?? []; track w.id) {
                  <mat-option [value]="w.id">{{ w.name }}</mat-option>
                }
              </mat-select>
              @if (form.controls.toWarehouseId.hasError('server')) {
                <mat-error>{{ form.controls.toWarehouseId.getError('server') }}</mat-error>
              }
            </mat-form-field>
          } @else {
            <mat-form-field>
              <mat-label i18n>Raktár</mat-label>
              <mat-select formControlName="warehouseId">
                @for (w of warehouses.value() ?? []; track w.id) {
                  <mat-option [value]="w.id">{{ w.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          }

          @if (mode === 'receipt') {
            <bf-supplier-picker [control]="supplier" i18n-label label="Szállító (nem kötelező)" />
          }

          @if (mode === 'issue' || mode === 'return') {
            <mat-form-field>
              <mat-label i18n>Projekt</mat-label>
              <input
                matInput
                [formControl]="projectSearch"
                [matAutocomplete]="projectAuto"
                [readonly]="!!data.project"
                (input)="projectInput()"
                i18n-placeholder
                placeholder="Szám vagy név"
              />
              <mat-autocomplete
                #projectAuto="matAutocomplete"
                [displayWith]="displayProject"
                (optionSelected)="chooseProject($event.option.value)"
              >
                @for (p of projectOptions.value() ?? []; track p.id) {
                  <mat-option [value]="p">{{ p.projectNo }} · {{ p.name }}</mat-option>
                }
              </mat-autocomplete>
              @if (projectError()) {
                <mat-hint class="error">{{ projectError() }}</mat-hint>
              }
            </mat-form-field>
            @if (project()) {
              <mat-form-field>
                <mat-label i18n>Munkafázis (nem kötelező)</mat-label>
                <mat-select formControlName="phaseId">
                  <mat-option [value]="null" i18n>Nincs megadva</mat-option>
                  @for (ph of phases.value() ?? []; track ph.id) {
                    <mat-option [value]="ph.id">{{ ph.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
          }

          @if (mode === 'adjust') {
            <mat-form-field>
              <mat-label i18n>Fajta</mat-label>
              <mat-select formControlName="type">
                <mat-option value="opening" i18n>Nyitókészlet</mat-option>
                <mat-option value="adjustment_in" i18n>Korrekció (+)</mat-option>
                <mat-option value="adjustment_out" i18n>Korrekció (−)</mat-option>
                <mat-option value="waste" i18n>Selejt</mat-option>
              </mat-select>
            </mat-form-field>
            <mat-form-field>
              <mat-label i18n>Ok</mat-label>
              <mat-select formControlName="reasonCode">
                @for (r of reasons; track r) {
                  <mat-option [value]="r">{{ reasonLabels[r] }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          }

          @if (mode === 'receipt' || mode === 'issue' || mode === 'return') {
            <mat-form-field>
              <mat-label i18n>Bizonylatszám</mat-label>
              <input matInput formControlName="documentRef" />
            </mat-form-field>
          }
        </div>

        <h3 class="lines-title" i18n>Tételek</h3>
        @for (line of lines.controls; track line; let i = $index) {
          <div class="line" [formGroup]="line" [class.with-cost]="showsCost()">
            <bf-material-picker [control]="line.controls.material" />
            <mat-form-field subscriptSizing="dynamic">
              <mat-label i18n>Mennyiség</mat-label>
              <input matInput formControlName="quantity" inputmode="decimal" />
              @if (line.controls.material.value; as m) {
                <span matTextSuffix>{{ m.unitCode }}</span>
              }
              @if (line.controls.quantity.hasError('server')) {
                <mat-error>{{ line.controls.quantity.getError('server') }}</mat-error>
              } @else if (line.controls.quantity.invalid) {
                <mat-error i18n>Pozitív szám.</mat-error>
              }
            </mat-form-field>
            @if (showsCost()) {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label i18n>Nettó egységár</mat-label>
                <input matInput formControlName="unitCost" inputmode="decimal" />
                <span matTextSuffix>Ft</span>
                @if (line.controls.unitCost.hasError('server')) {
                  <mat-error>{{ line.controls.unitCost.getError('server') }}</mat-error>
                } @else if (line.controls.unitCost.invalid) {
                  <mat-error i18n>Adj meg árat.</mat-error>
                }
              </mat-form-field>
            }
            <button
              mat-icon-button
              type="button"
              (click)="removeLine(i)"
              [disabled]="lines.length === 1"
              i18n-aria-label
              aria-label="Sor törlése"
            >
              <mat-icon svgIcon="delete" />
            </button>
          </div>
        }
        <button mat-button type="button" (click)="addLine()">
          <mat-icon svgIcon="add" />
          <ng-container i18n>Sor</ng-container>
        </button>

        <mat-form-field class="notes">
          <mat-label>{{ mode === 'adjust' ? notesRequiredLabel : notesLabel }}</mat-label>
          <textarea matInput formControlName="notes" rows="2"></textarea>
          @if (form.controls.notes.hasError('server')) {
            <mat-error>{{ form.controls.notes.getError('server') }}</mat-error>
          } @else if (form.controls.notes.hasError('required')) {
            <mat-error i18n>Írd le a korrekció okát.</mat-error>
          }
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Rögzítés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .lines-title {
        margin: 8px 0 4px;
        font: var(--mat-sys-title-small);
      }
      .line {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 140px 40px;
        gap: 8px;
        align-items: start;
        padding: 6px 0;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }
      .line.with-cost {
        grid-template-columns: minmax(0, 1fr) 130px 170px 40px;
      }
      .line > button {
        margin-top: 8px;
      }
      @media (max-width: 599.98px) {
        .line,
        .line.with-cost {
          grid-template-columns: 1fr 1fr 40px;
        }
        .line > bf-material-picker {
          grid-column: 1 / -1;
        }
        .line.with-cost > button {
          grid-column: 3;
          grid-row: 2;
        }
      }
      .notes {
        width: 100%;
        margin-top: 12px;
      }
      .error {
        color: var(--mat-sys-error);
      }
    `,
  ],
})
export class MovementDialog {
  protected readonly data = inject<MovementDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(InventoryApi);
  private readonly projectsApi = inject(ProjectsApi);

  protected readonly mode = this.data.mode;
  protected readonly title = TITLES[this.data.mode];
  protected readonly reasons = ADJUSTMENT_REASONS;
  protected readonly reasonLabels = ADJUSTMENT_REASON_LABELS;
  protected readonly notesLabel = $localize`Megjegyzés`;
  protected readonly notesRequiredLabel = $localize`Indoklás`;

  protected readonly warehouses = rxResource({
    stream: () => this.api.warehouses().pipe(map((ws) => ws.filter((w) => w.isActive))),
  });

  protected readonly form = new FormGroup({
    warehouseId: new FormControl<string | null>(this.data.warehouseId ?? null, {
      validators: [Validators.required],
    }),
    toWarehouseId: new FormControl<string | null>(null),
    phaseId: new FormControl<string | null>(this.data.phaseId ?? null),
    type: new FormControl<AdjustmentType>('adjustment_out', { nonNullable: true }),
    reasonCode: new FormControl<AdjustmentReason>('stocktake', { nonNullable: true }),
    documentRef: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', {
      nonNullable: true,
      validators: this.data.mode === 'adjust' ? [Validators.required] : [],
    }),
    lines: new FormArray<LineForm>(
      (this.data.lines?.length ? this.data.lines : [{ material: null, quantity: '' }]).map((l) =>
        this.newLine(l.material, l.quantity ?? ''),
      ),
    ),
  });
  protected readonly state = new DialogSaveState<MovementBatch>(this.form, inject(MatDialogRef));
  private readonly type = toSignal(this.form.controls.type.valueChanges, {
    initialValue: this.form.controls.type.value,
  });
  protected readonly showsCost = computed(
    () =>
      this.mode === 'receipt' ||
      (this.mode === 'adjust' && (this.type() === 'opening' || this.type() === 'adjustment_in')),
  );

  // Project choice (issue and return).
  protected readonly project = signal<ProjectRef | null>(this.data.project ?? null);
  protected readonly projectError = signal<string | null>(null);
  protected readonly projectSearch = new FormControl(
    this.data.project ? `${this.data.project.projectNo} · ${this.data.project.name}` : '',
    { nonNullable: true },
  );
  private readonly term = toSignal(
    this.projectSearch.valueChanges.pipe(debounceTime(250), distinctUntilChanged()),
    { initialValue: '' },
  );
  protected readonly projectOptions = rxResource({
    params: () => (this.project() ? '' : this.term().trim()),
    stream: ({ params }) =>
      params.length < 2
        ? of([])
        : this.projectsApi
            .list({ page: 1, pageSize: 20, sort: '-updatedAt', filters: { search: params } })
            .pipe(
              map((r) => r.data),
              catchError(() => of([])),
            ),
  });
  protected readonly phases = rxResource({
    params: () => this.project()?.id ?? null,
    stream: ({ params }) =>
      params ? this.projectsApi.phases(params).pipe(catchError(() => of([]))) : of([]),
  });

  protected readonly supplier = new FormControl<SupplierRef | null>(null);

  constructor() {
    // Default warehouse when none was given.
    if (!this.data.warehouseId) {
      this.api.warehouses().subscribe((ws) => {
        const preferred = ws.find((w) => w.isDefault && w.isActive) ?? ws.find((w) => w.isActive);
        if (preferred && !this.form.controls.warehouseId.value) {
          this.form.controls.warehouseId.setValue(preferred.id);
        }
      });
    }
  }

  protected get lines(): FormArray<LineForm> {
    return this.form.controls.lines;
  }

  private newLine(material: MaterialRef | null, quantity: string): LineForm {
    return new FormGroup({
      material: new FormControl<MaterialRef | null>(material, Validators.required),
      quantity: new FormControl(quantity, {
        nonNullable: true,
        validators: [Validators.required, decimalValidator(4, { positive: true })],
      }),
      unitCost: new FormControl('', {
        nonNullable: true,
        validators: [decimalValidator(4)],
      }),
    });
  }

  protected addLine(): void {
    this.lines.push(this.newLine(null, ''));
  }

  protected removeLine(i: number): void {
    this.lines.removeAt(i);
  }

  protected readonly displayProject = (p: ProjectRef | string | null): string =>
    typeof p === 'string' ? p : p ? `${p.projectNo} · ${p.name}` : '';

  protected chooseProject(p: ProjectRef): void {
    this.project.set({ id: p.id, projectNo: p.projectNo, name: p.name });
    this.projectError.set(null);
    this.projectSearch.setValue(this.displayProject(p), { emitEvent: false });
    this.form.controls.phaseId.setValue(null);
  }

  protected projectInput(): void {
    if (this.project()) {
      this.project.set(null);
      this.form.controls.phaseId.setValue(null);
    }
  }

  protected save(): void {
    const v = this.form.getRawValue();
    const needsProject = this.mode === 'issue' || this.mode === 'return';
    const project = this.project();
    if (needsProject && !project) {
      this.projectError.set($localize`Válaszd ki a projektet.`);
      return;
    }
    // Receipts and opening stock need a unit cost on every line.
    if (this.mode === 'receipt' || (this.mode === 'adjust' && v.type === 'opening')) {
      for (const line of this.lines.controls) {
        if (!line.controls.unitCost.value.trim()) {
          line.controls.unitCost.setErrors({ required: true });
          line.controls.unitCost.markAsTouched();
        }
      }
    }
    const lines = v.lines.map((l) => ({
      materialId: l.material?.id ?? '',
      quantity: parseDecimalInput(l.quantity, 4) ?? l.quantity,
      unitCost: l.unitCost.trim() ? (parseDecimalInput(l.unitCost, 4) ?? l.unitCost) : null,
    }));
    const common = {
      notes: v.notes.trim() || null,
      documentRef: v.documentRef.trim() || null,
    };
    let request: () => Observable<MovementBatch>;
    switch (this.mode) {
      case 'receipt':
        request = () =>
          this.api.receipt({
            ...common,
            warehouseId: v.warehouseId ?? '',
            supplierId: this.supplier.value?.id ?? null,
            lines: lines.map((l) => ({ ...l, unitCost: l.unitCost ?? '' })),
          });
        break;
      case 'issue':
        request = () =>
          this.api.issue({
            ...common,
            warehouseId: v.warehouseId ?? '',
            projectId: project!.id,
            phaseId: v.phaseId,
            lines: lines.map((l) => ({ materialId: l.materialId, quantity: l.quantity })),
          });
        break;
      case 'return':
        request = () =>
          this.api.returnFromProject({
            ...common,
            warehouseId: v.warehouseId ?? '',
            projectId: project!.id,
            phaseId: v.phaseId,
            lines: lines.map((l) => ({ materialId: l.materialId, quantity: l.quantity })),
          });
        break;
      case 'transfer':
        request = () =>
          this.api.transfer({
            notes: common.notes,
            fromWarehouseId: v.warehouseId ?? '',
            toWarehouseId: v.toWarehouseId ?? '',
            lines: lines.map((l) => ({ materialId: l.materialId, quantity: l.quantity })),
          });
        break;
      case 'adjust':
        request = () =>
          this.api.adjust({
            notes: common.notes,
            warehouseId: v.warehouseId ?? '',
            type: v.type,
            reasonCode: v.reasonCode,
            lines,
          });
        break;
    }
    this.state.run(request);
  }
}
