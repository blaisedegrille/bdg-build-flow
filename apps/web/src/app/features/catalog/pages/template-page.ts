import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import {
  USAGE_MODES,
  type UsageMode,
  type WorkItemTemplate,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { catchError, of } from 'rxjs';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { MoneyPipe, decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { SettingsApi } from '../../settings/data-access/settings.api';
import { CatalogApi } from '../data-access/catalog.api';
import { RATE_BASIS_LABELS, USAGE_MODE_LABELS } from '../ui/catalog-labels';
import { MaterialPicker, type MaterialRef } from '../ui/material-picker';
import { treeOptions } from '../ui/tree-options';

const CODE = /^[\p{L}\p{N}][\p{L}\p{N}._\-/]*$/u;
const NORM = decimalValidator(6, { positive: true });

type MaterialLine = FormGroup<{
  material: FormControl<MaterialRef | null>;
  normQty: FormControl<string>;
  wastePct: FormControl<string>;
  /** Shown for orientation only; estimates copy the price when the template is used. */
  currentPrice: FormControl<string | null>;
}>;
type LaborLine = FormGroup<{
  laborCategoryId: FormControl<string>;
  normHours: FormControl<string>;
}>;
type EquipmentLine = FormGroup<{
  rateCardId: FormControl<string>;
  usageMode: FormControl<UsageMode>;
  usageNorm: FormControl<string>;
}>;

const materialLine = (m?: WorkItemTemplate['materials'][number]): MaterialLine =>
  new FormGroup({
    material: new FormControl<MaterialRef | null>(
      m ? { id: m.materialId, sku: m.sku, name: m.name, unitCode: m.unitCode } : null,
      { validators: Validators.required },
    ),
    normQty: new FormControl(decimalToInput(m?.normQty ?? ''), {
      nonNullable: true,
      validators: [Validators.required, NORM],
    }),
    wastePct: new FormControl(decimalToInput(m?.wastePct ?? '0'), {
      nonNullable: true,
      validators: decimalValidator(4, { max100: true }),
    }),
    currentPrice: new FormControl<string | null>(m?.currentPrice ?? null),
  });
const laborLine = (l?: WorkItemTemplate['labor'][number]): LaborLine =>
  new FormGroup({
    laborCategoryId: new FormControl(l?.laborCategoryId ?? '', {
      nonNullable: true,
      validators: Validators.required,
    }),
    normHours: new FormControl(decimalToInput(l?.normHours ?? ''), {
      nonNullable: true,
      validators: [Validators.required, NORM],
    }),
  });
const equipmentLine = (e?: WorkItemTemplate['equipment'][number]): EquipmentLine =>
  new FormGroup({
    rateCardId: new FormControl(e?.rateCardId ?? '', {
      nonNullable: true,
      validators: Validators.required,
    }),
    usageMode: new FormControl<UsageMode>(e?.usageMode ?? 'per_unit', { nonNullable: true }),
    usageNorm: new FormControl(decimalToInput(e?.usageNorm ?? ''), {
      nonNullable: true,
      validators: [Validators.required, NORM],
    }),
  });

/** Editor of one norm-library item; `id` "new" creates one. Read-only without manage-library. */
@Component({
  selector: 'bf-template-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MoneyPipe,
    PageHeader,
    MaterialPicker,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './template-page.html',
  styleUrls: ['../../../shared/ui/detail-page.scss', './template-page.scss'],
})
export class TemplatePage {
  readonly id = input.required<string>();
  private readonly api = inject(CatalogApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canManage = computed(() =>
    hasPermission(this.grants(), 'cost-estimation.manage-library'),
  );
  protected readonly isNew = computed(() => this.id() === 'new');
  protected readonly newTitle = $localize`Új normatétel`;
  protected readonly usageModes = USAGE_MODES;
  protected readonly usageLabels = USAGE_MODE_LABELS;
  protected readonly basisLabels: Record<string, string> = RATE_BASIS_LABELS;

  protected readonly template = rxResource({
    params: () => (this.isNew() ? null : this.id()),
    stream: ({ params }) => (params ? this.api.template(params) : of(null)),
  });
  protected readonly units = toSignal(
    inject(SettingsApi)
      .units()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  protected readonly labor = toSignal(this.api.laborCategories().pipe(catchError(() => of([]))), {
    initialValue: [],
  });
  protected readonly cards = toSignal(this.api.rateCards().pipe(catchError(() => of([]))), {
    initialValue: [],
  });
  private readonly workCategories = toSignal(
    this.api.workCategories().pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  protected readonly categoryOptions = computed(() =>
    treeOptions(this.workCategories(), (c) => `${c.code} ${c.name}`),
  );
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly form = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(30), Validators.pattern(CODE)],
    }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
    workCategoryId: new FormControl<string | null>(null),
    unitId: new FormControl('', { nonNullable: true, validators: Validators.required }),
    additionalUnitCost: new FormControl('0', {
      nonNullable: true,
      validators: decimalValidator(4),
    }),
    description: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
    isActive: new FormControl(true, { nonNullable: true }),
    materials: new FormArray<MaterialLine>([]),
    labor: new FormArray<LaborLine>([]),
    equipment: new FormArray<EquipmentLine>([]),
  });

  constructor() {
    effect(() => {
      const t = this.template.value();
      const canManage = this.canManage();
      untracked(() => {
        if (t) this.fill(t);
        if (canManage) this.form.enable({ emitEvent: false });
        else this.form.disable({ emitEvent: false });
      });
    });
  }

  private fill(t: WorkItemTemplate): void {
    const f = this.form.controls;
    f.materials.clear();
    t.materials.forEach((m) => f.materials.push(materialLine(m)));
    f.labor.clear();
    t.labor.forEach((l) => f.labor.push(laborLine(l)));
    f.equipment.clear();
    t.equipment.forEach((e) => f.equipment.push(equipmentLine(e)));
    this.form.patchValue({
      code: t.code,
      name: t.name,
      workCategoryId: t.workCategory?.id ?? null,
      unitId: t.unitId,
      additionalUnitCost: decimalToInput(t.additionalUnitCost),
      description: t.description ?? '',
      notes: t.notes ?? '',
      isActive: t.isActive,
    });
    this.form.markAsPristine();
  }

  protected addMaterial(): void {
    this.form.controls.materials.push(materialLine());
  }
  protected addLabor(): void {
    this.form.controls.labor.push(laborLine());
  }
  protected addEquipment(): void {
    this.form.controls.equipment.push(equipmentLine());
  }
  protected removeLine(array: FormArray, index: number): void {
    array.removeAt(index);
    this.form.markAsDirty();
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.formError.set($localize`Javítsd a megjelölt mezőket.`);
      return;
    }
    const v = this.form.getRawValue();
    const t = this.template.value();
    this.saving.set(true);
    this.formError.set(null);
    this.api
      .saveTemplate(t?.id ?? null, {
        code: v.code.trim(),
        name: v.name.trim(),
        workCategoryId: v.workCategoryId,
        unitId: v.unitId,
        additionalUnitCost: parseDecimalInput(v.additionalUnitCost || '0') ?? '0',
        description: v.description.trim() || null,
        notes: v.notes.trim() || null,
        isActive: v.isActive,
        materials: v.materials.map((m) => ({
          materialId: m.material!.id,
          normQty: parseDecimalInput(m.normQty, 6)!,
          wastePct: parseDecimalInput(m.wastePct || '0') ?? '0',
        })),
        labor: v.labor.map((l) => ({
          laborCategoryId: l.laborCategoryId,
          normHours: parseDecimalInput(l.normHours, 6)!,
        })),
        equipment: v.equipment.map((e) => ({
          rateCardId: e.rateCardId,
          usageMode: e.usageMode,
          usageNorm: parseDecimalInput(e.usageNorm, 6)!,
        })),
        ...(t ? { version: t.version } : {}),
      })
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          this.snackBar.open($localize`Normatétel mentve.`, undefined, { duration: 3000 });
          if (!t) {
            void this.router.navigate(['/norm-library', saved.id], { replaceUrl: true });
          } else {
            this.template.set(saved);
          }
        },
        error: (error: unknown) => {
          this.saving.set(false);
          const problem = problemOf(error);
          const unmatched = applyFieldErrors(this.form, problem);
          if (unmatched.length) this.formError.set(unmatched.join(' '));
          else if (problem?.errors?.length) {
            this.formError.set($localize`Javítsd a megjelölt mezőket.`);
          } else this.formError.set(generalErrorMessage(error));
        },
      });
  }

  protected remove(t: WorkItemTemplate): void {
    confirmAction(this.dialog, {
      title: $localize`Normatétel törlése`,
      message: $localize`Biztosan törlöd: ${t.code}:code: ${t.name}:name:? A már elkészült költségvetéseket nem érinti.`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.removeTemplate(t.id).subscribe({
        next: () => {
          this.snackBar.open($localize`Normatétel törölve.`, undefined, { duration: 3000 });
          void this.router.navigate(['/norm-library']);
        },
        error: (error: unknown) =>
          this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 }),
      });
    });
  }

  protected unitSymbol(id: string): string {
    return this.units().find((u) => u.id === id)?.symbol ?? '';
  }

  protected cardBasis(id: string): string {
    const card = this.cards().find((c) => c.id === id);
    return card ? (this.basisLabels[card.rateBasis] ?? '') : '';
  }
}
