import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  COST_CATEGORIES,
  EXPENSE_ALLOCATIONS,
  type CostCategory,
  type Expense,
  type ExpenseAllocation,
  type ExpenseCalculation,
  type ProjectPhase,
  type SaveExpenseRequest,
} from '@buildflow/contracts';
import { catchError, debounceTime, map, of, switchMap } from 'rxjs';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { MoneyPipe, decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { MaterialPicker, type MaterialRef } from '../../catalog/ui/material-picker';
import { SupplierPicker, type SupplierRef } from '../../catalog/ui/supplier-picker';
import { InventoryApi } from '../../inventory/data-access/inventory.api';
import { COST_CATEGORY_LABELS } from '../../inventory/ui/inventory-labels';
import { ProjectsApi } from '../../projects/data-access/projects.api';
import { ProjectPicker, type ProjectRef } from '../../projects/ui/project-picker';
import { SettingsApi } from '../../settings/data-access/settings.api';
import { ExpensesApi } from '../data-access/expenses.api';
import { ALLOCATION_LABELS } from '../ui/expense-labels';

const lineGroup = (vatRateId = '', allocation: ExpenseAllocation = 'project') =>
  new FormGroup({
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(500)],
    }),
    allocation: new FormControl<ExpenseAllocation>(allocation, { nonNullable: true }),
    project: new FormControl<ProjectRef | null>(null),
    phaseId: new FormControl('', { nonNullable: true }),
    warehouseId: new FormControl('', { nonNullable: true }),
    material: new FormControl<MaterialRef | null>(null),
    quantity: new FormControl('1', {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4, { positive: true })],
    }),
    unitCode: new FormControl('db', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(20)],
    }),
    unitPriceNet: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4)],
    }),
    vatRateId: new FormControl(vatRateId, { nonNullable: true, validators: Validators.required }),
    costCategory: new FormControl<CostCategory>('material', { nonNullable: true }),
  });

type LineGroup = ReturnType<typeof lineGroup>;

/**
 * Kiadás rögzítése: a supplier document with lines charged to a project, received into a
 * warehouse or booked as overhead. Amounts are computed by the server as you type.
 */
@Component({
  selector: 'bf-expense-edit-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MoneyPipe,
    PageHeader,
    ProjectPicker,
    MaterialPicker,
    SupplierPicker,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a mat-button [routerLink]="id ? ['/expenses', id] : '/expenses'" class="back">
      <mat-icon svgIcon="arrow_back" />
      <ng-container i18n>Kiadások</ng-container>
    </a>
    <bf-page-header [title]="id ? editTitle : newTitle" [subtitle]="loaded()?.expenseNo ?? ''" />
    @if (loading()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <form [formGroup]="form" (ngSubmit)="save(false)" novalidate>
      <section class="card">
        <h2 i18n>Bizonylat</h2>
        <div class="row">
          <bf-supplier-picker class="grow" [control]="form.controls.supplier" />
          @if (!form.controls.supplier.value) {
            <mat-form-field class="grow">
              <mat-label i18n>Eladó neve (ha nincs a törzsben)</mat-label>
              <input matInput formControlName="vendorName" />
              @if (form.controls.vendorName.hasError('server')) {
                <mat-error>{{ form.controls.vendorName.getError('server') }}</mat-error>
              }
            </mat-form-field>
          }
        </div>
        <div class="row">
          <mat-form-field class="grow">
            <mat-label i18n>Bizonylatszám</mat-label>
            <input matInput formControlName="documentNumber" />
            @if (form.controls.documentNumber.hasError('server')) {
              <mat-error>{{ form.controls.documentNumber.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field class="date">
            <mat-label i18n>Kelt</mat-label>
            <input matInput type="date" formControlName="documentDate" />
          </mat-form-field>
          <mat-form-field class="date">
            <mat-label i18n>Teljesítés</mat-label>
            <input matInput type="date" formControlName="fulfilmentDate" />
          </mat-form-field>
          <mat-form-field class="date">
            <mat-label i18n>Fizetési határidő</mat-label>
            <input matInput type="date" formControlName="dueDate" />
            @if (form.controls.dueDate.hasError('server')) {
              <mat-error>{{ form.controls.dueDate.getError('server') }}</mat-error>
            }
          </mat-form-field>
        </div>
      </section>

      <section class="card">
        <h2>
          <ng-container i18n>Tételek</ng-container>
          <button mat-button type="button" (click)="addLine()" i18n>+ Tétel</button>
        </h2>
        @for (g of form.controls.lines.controls; track g; let i = $index) {
          <div class="line" [formGroup]="g">
            <div class="row">
              <mat-form-field class="grow">
                <mat-label i18n>Megnevezés</mat-label>
                <input matInput formControlName="description" />
                @if (g.controls.description.invalid) {
                  <mat-error i18n>Kötelező.</mat-error>
                }
              </mat-form-field>
              <mat-form-field class="alloc">
                <mat-label i18n>Hova</mat-label>
                <mat-select formControlName="allocation">
                  @for (a of allocations; track a) {
                    <mat-option [value]="a">{{ allocationLabels[a] }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              @if (form.controls.lines.length > 1) {
                <button
                  mat-icon-button
                  type="button"
                  (click)="removeLine(i)"
                  i18n-aria-label
                  aria-label="Tétel törlése"
                >
                  <mat-icon svgIcon="delete" />
                </button>
              }
            </div>
            @switch (g.controls.allocation.value) {
              @case ('project') {
                <div class="row">
                  <bf-project-picker class="grow" [control]="g.controls.project" />
                  @if (phasesOf(g.controls.project.value?.id).length > 0) {
                    <mat-form-field class="phase">
                      <mat-label i18n>Szakasz</mat-label>
                      <mat-select formControlName="phaseId">
                        <mat-option value="" i18n>Nincs megadva</mat-option>
                        @for (p of phasesOf(g.controls.project.value?.id); track p.id) {
                          <mat-option [value]="p.id">{{ p.name }}</mat-option>
                        }
                      </mat-select>
                    </mat-form-field>
                  }
                  <mat-form-field class="category">
                    <mat-label i18n>Költségnem</mat-label>
                    <mat-select formControlName="costCategory">
                      @for (c of categories; track c) {
                        <mat-option [value]="c">{{ categoryLabels[c] }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                </div>
              }
              @case ('warehouse') {
                <div class="row">
                  <mat-form-field class="warehouse">
                    <mat-label i18n>Raktár</mat-label>
                    <mat-select formControlName="warehouseId">
                      @for (w of warehouses(); track w.id) {
                        <mat-option [value]="w.id">{{ w.name }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <bf-material-picker class="grow" [control]="g.controls.material" />
                </div>
              }
            }
            @if (targetError(g); as message) {
              <p class="field-error" role="alert">{{ message }}</p>
            }
            <div class="row amounts">
              <mat-form-field class="qty">
                <mat-label i18n>Mennyiség</mat-label>
                <input matInput inputmode="decimal" formControlName="quantity" />
                @if (g.controls.quantity.invalid) {
                  <mat-error i18n>Pl. 2,5</mat-error>
                }
              </mat-form-field>
              <mat-form-field class="unit">
                <mat-label i18n>Egység</mat-label>
                @if (g.controls.allocation.value === 'warehouse') {
                  <input matInput [value]="g.controls.material.value?.unitCode ?? ''" disabled />
                } @else {
                  <input matInput formControlName="unitCode" />
                }
              </mat-form-field>
              <mat-form-field class="price">
                <mat-label i18n>Nettó egységár</mat-label>
                <input matInput inputmode="decimal" formControlName="unitPriceNet" />
                @if (g.controls.unitPriceNet.invalid) {
                  <mat-error i18n>Pl. 4990</mat-error>
                }
              </mat-form-field>
              <mat-form-field class="vat">
                <mat-label i18n>ÁFA</mat-label>
                <mat-select formControlName="vatRateId">
                  @for (v of vatRates(); track v.id) {
                    <mat-option [value]="v.id">{{ v.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <div class="line-total">
                @if (calc()?.lines?.[i]; as a) {
                  <strong>{{ a.gross | bfMoney }}</strong>
                  <span class="secondary"
                    ><ng-container i18n>nettó</ng-container> {{ a.net | bfMoney }}</span
                  >
                }
              </div>
            </div>
          </div>
        }
        @if (calc(); as c) {
          <dl class="totals">
            <dt i18n>Nettó</dt>
            <dd>{{ c.totals.net | bfMoney }}</dd>
            <dt i18n>ÁFA</dt>
            <dd>{{ c.totals.vat | bfMoney }}</dd>
            <dt i18n>Bruttó</dt>
            <dd>
              <strong>{{ c.totals.gross | bfMoney }}</strong>
            </dd>
          </dl>
        }
      </section>

      <section class="card">
        <mat-form-field class="full">
          <mat-label i18n>Megjegyzés</mat-label>
          <textarea matInput rows="2" formControlName="notes"></textarea>
        </mat-form-field>
      </section>

      <div class="actions">
        <a mat-button [routerLink]="id ? ['/expenses', id] : '/expenses'" i18n>Mégse</a>
        <button mat-stroked-button type="submit" [disabled]="saving()" i18n>
          Mentés piszkozatként
        </button>
        <button mat-flat-button type="button" [disabled]="saving()" (click)="save(true)">
          <mat-icon svgIcon="check" />
          <ng-container i18n>Mentés és könyvelés</ng-container>
        </button>
      </div>
    </form>
  `,
  styleUrl: '../../../shared/ui/detail-page.scss',
  styles: `
    form {
      max-width: 1000px;
    }
    mat-form-field,
    bf-project-picker,
    bf-supplier-picker,
    bf-material-picker {
      margin-bottom: 12px;
    }
    .row {
      display: flex;
      column-gap: 12px;
      align-items: flex-start;
      flex-wrap: wrap;
    }
    .grow {
      flex: 1 1 260px;
      min-width: 0;
    }
    .date {
      width: 170px;
    }
    .alloc {
      width: 140px;
    }
    .phase,
    .category,
    .warehouse {
      width: 200px;
    }
    .qty {
      width: 120px;
    }
    .unit {
      width: 90px;
    }
    .price {
      width: 160px;
    }
    .vat {
      width: 170px;
    }
    .full {
      width: 100%;
    }
    .line {
      padding-top: 12px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .line:first-of-type {
      border-top: none;
      padding-top: 0;
    }
    .line-total {
      flex: 1 1 140px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      padding-top: 8px;
      white-space: nowrap;
    }
    .field-error {
      margin: -8px 0 12px;
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-small);
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    dl.totals {
      display: grid;
      grid-template-columns: max-content max-content;
      justify-content: end;
      gap: 4px 24px;
      margin: 8px 0 0;
      padding-top: 12px;
      border-top: 2px solid var(--mat-sys-outline-variant);
      dd {
        margin: 0;
        text-align: right;
      }
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 32px;
    }
  `,
})
export class ExpenseEditPage {
  private readonly api = inject(ExpensesApi);
  private readonly projectsApi = inject(ProjectsApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id');
  protected readonly newTitle = $localize`Új kiadás`;
  protected readonly editTitle = $localize`Kiadás szerkesztése`;
  protected readonly allocations = EXPENSE_ALLOCATIONS;
  protected readonly allocationLabels = ALLOCATION_LABELS;
  protected readonly categories = COST_CATEGORIES;
  protected readonly categoryLabels = COST_CATEGORY_LABELS;

  protected readonly vatRates = toSignal(
    inject(SettingsApi)
      .vatRates()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  protected readonly warehouses = toSignal(
    inject(InventoryApi)
      .warehouses()
      .pipe(
        map((ws) => ws.filter((w) => w.isActive)),
        catchError(() => of([])),
      ),
    { initialValue: [] },
  );

  protected readonly form = new FormGroup({
    supplier: new FormControl<SupplierRef | null>(null),
    vendorName: new FormControl('', { nonNullable: true, validators: Validators.maxLength(200) }),
    documentNumber: new FormControl('', {
      nonNullable: true,
      validators: Validators.maxLength(100),
    }),
    documentDate: new FormControl(new Date().toLocaleDateString('sv-SE'), {
      nonNullable: true,
      validators: Validators.required,
    }),
    fulfilmentDate: new FormControl('', { nonNullable: true }),
    dueDate: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true, validators: Validators.maxLength(5000) }),
    lines: new FormArray<LineGroup>([]),
  });

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly loaded = signal<Expense | null>(null);
  protected readonly calc = signal<ExpenseCalculation | null>(null);
  private readonly phases = signal<Record<string, ProjectPhase[]>>({});

  constructor() {
    if (this.id) {
      this.loading.set(true);
      this.api.get(this.id).subscribe({
        next: (x) => {
          this.loaded.set(x);
          this.fill(x);
          this.loading.set(false);
        },
        error: (e: unknown) => {
          this.loading.set(false);
          this.error.set(generalErrorMessage(e));
        },
      });
    } else {
      this.addLine();
    }
    // Live amounts, computed by the server.
    this.form.controls.lines.valueChanges
      .pipe(
        debounceTime(300),
        map(() =>
          this.form.controls.lines.getRawValue().map((l) => ({
            quantity: parseDecimalInput(l.quantity, 4) ?? '',
            unitPriceNet: parseDecimalInput(l.unitPriceNet, 4) ?? '',
            vatRateId: l.vatRateId,
          })),
        ),
        switchMap((lines) => this.api.calculate({ lines }).pipe(catchError(() => of(null)))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((c) => this.calc.set(c));
  }

  /** Server errors on the line's target, which the pickers do not display themselves. */
  protected targetError(g: LineGroup): string | null {
    const c = g.controls;
    return (
      (c.project.getError('server') as string | undefined) ??
      (c.material.getError('server') as string | undefined) ??
      (c.warehouseId.getError('server') as string | undefined) ??
      (c.phaseId.getError('server') as string | undefined) ??
      null
    );
  }

  protected phasesOf(projectId: string | undefined): ProjectPhase[] {
    return projectId ? (this.phases()[projectId] ?? []) : [];
  }

  protected addLine(): void {
    const lines = this.form.controls.lines.controls;
    const last = lines[lines.length - 1]?.getRawValue();
    const defaultVat =
      last?.vatRateId ?? this.vatRates().find((v) => v.kind === 'standard' && v.isActive)?.id ?? '';
    const g = lineGroup(defaultVat, last?.allocation ?? 'project');
    if (last) {
      g.patchValue({
        project: last.project,
        phaseId: last.phaseId,
        warehouseId: last.warehouseId,
        costCategory: last.costCategory,
      });
    }
    this.watch(g);
    this.form.controls.lines.push(g);
  }

  protected removeLine(i: number): void {
    this.form.controls.lines.removeAt(i);
  }

  protected save(post: boolean): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const body: SaveExpenseRequest = {
      supplierId: v.supplier?.id ?? null,
      vendorName: v.supplier ? null : v.vendorName.trim() || null,
      documentNumber: v.documentNumber.trim() || null,
      documentDate: v.documentDate,
      fulfilmentDate: v.fulfilmentDate || null,
      dueDate: v.dueDate || null,
      notes: v.notes.trim() || null,
      lines: v.lines.map((l) => ({
        description: l.description.trim(),
        allocation: l.allocation,
        materialId: l.material?.id ?? null,
        quantity: parseDecimalInput(l.quantity, 4) ?? l.quantity,
        unitCode: l.allocation === 'warehouse' ? (l.material?.unitCode ?? 'db') : l.unitCode.trim(),
        unitPriceNet: parseDecimalInput(l.unitPriceNet, 4) ?? l.unitPriceNet,
        vatRateId: l.vatRateId,
        projectId: l.allocation === 'project' ? (l.project?.id ?? null) : null,
        phaseId: l.allocation === 'project' ? l.phaseId || null : null,
        warehouseId: l.allocation === 'warehouse' ? l.warehouseId || null : null,
        costCategory: l.allocation === 'project' ? l.costCategory : 'material',
      })),
      post,
      ...(this.id ? { version: this.loaded()?.version } : {}),
    };
    this.saving.set(true);
    this.error.set(null);
    this.api.save(this.id, body).subscribe({
      next: (x) => void this.router.navigate(['/expenses', x.id]),
      error: (e: unknown) => {
        this.saving.set(false);
        const problem = problemOf(e);
        // The API names ids (projectId); the form holds the picked objects (project).
        const renamed = problem && {
          ...problem,
          errors: problem.errors?.map((f) => ({
            ...f,
            field: f.field.replace(/(project|material|supplier)Id$/, '$1'),
          })),
        };
        const unmatched = applyFieldErrors(this.form, renamed);
        if (unmatched.length > 0) this.error.set(unmatched.join(' '));
        else if (!problem?.errors?.length)
          this.error.set(problem?.detail ?? generalErrorMessage(e));
      },
    });
  }

  /** Loads the phases of a line's project and defaults the line text from the material. */
  private watch(g: LineGroup): void {
    g.controls.project.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      if (!this.loading()) g.controls.phaseId.setValue('');
      if (p) this.loadPhases(p.id);
    });
    g.controls.material.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((m) => {
      if (m && !g.controls.description.value.trim()) g.controls.description.setValue(m.name);
    });
  }

  private loadPhases(projectId: string): void {
    if (this.phases()[projectId]) return;
    this.phases.update((all) => ({ ...all, [projectId]: [] }));
    this.projectsApi
      .phases(projectId)
      .pipe(catchError(() => of([])))
      .subscribe((list) => this.phases.update((all) => ({ ...all, [projectId]: list })));
  }

  private fill(x: Expense): void {
    this.form.patchValue({
      supplier: x.supplier,
      vendorName: x.vendorName ?? '',
      documentNumber: x.documentNumber ?? '',
      documentDate: x.documentDate,
      fulfilmentDate: x.fulfilmentDate ?? '',
      dueDate: x.dueDate ?? '',
      notes: x.notes ?? '',
    });
    for (const l of x.lines) {
      const g = lineGroup(l.vatRate.id, l.allocation);
      this.watch(g);
      g.patchValue({
        description: l.description,
        project: l.project,
        phaseId: l.phase?.id ?? '',
        warehouseId: l.warehouse?.id ?? '',
        material: l.material
          ? { id: l.material.id, sku: l.material.sku, name: l.material.name, unitCode: l.unitCode }
          : null,
        quantity: decimalToInput(l.quantity),
        unitCode: l.unitCode,
        unitPriceNet: decimalToInput(l.unitPriceNet),
        costCategory: l.costCategory,
      });
      this.form.controls.lines.push(g);
    }
  }
}
