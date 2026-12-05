import { TextFieldModule } from '@angular/cdk/text-field';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  USAGE_MODES,
  type CostEstimate,
  type EstimateEquipmentInput,
  type EstimateItem,
  type EstimateLaborInput,
  type EstimateMaterialInput,
  type PricingMode,
  type SaveItemRequest,
  type UsageMode,
  type WorkItemTemplateSummary,
} from '@buildflow/contracts';
import { catchError, debounceTime, distinctUntilChanged, map, of } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { CatalogApi } from '../../catalog/data-access/catalog.api';
import { RATE_BASIS_LABELS, USAGE_MODE_LABELS } from '../../catalog/ui/catalog-labels';
import { MaterialPicker, type MaterialRef } from '../../catalog/ui/material-picker';
import { SettingsApi } from '../../settings/data-access/settings.api';
import { EstimatesApi } from '../data-access/estimates.api';
import { PRICE_SOURCE_LABELS } from './estimate-labels';

export interface ItemDialogData {
  estimate: CostEstimate;
  sectionId: string;
  item?: EstimateItem;
}

type MaterialForm = FormGroup<{
  free: FormControl<boolean>;
  materialId: FormControl<MaterialRef | null>;
  name: FormControl<string>;
  unitCode: FormControl<string>;
  normQty: FormControl<string>;
  wastePct: FormControl<string>;
  unitPrice: FormControl<string>;
}>;
type LaborForm = FormGroup<{
  laborCategoryId: FormControl<string | null>;
  normHours: FormControl<string>;
  hourlyRate: FormControl<string>;
}>;
type EquipmentForm = FormGroup<{
  rateCardId: FormControl<string | null>;
  usageMode: FormControl<UsageMode>;
  usageQty: FormControl<string>;
  rate: FormControl<string>;
}>;

const norm = (required = true) =>
  required
    ? [Validators.required, decimalValidator(6, { positive: true })]
    : [decimalValidator(6, { positive: true })];

/**
 * Adds or edits a work item. New items come from the norm library (the server copies the
 * norms and today's prices) or are entered by hand; existing ones edit their component
 * lines. Prices stay as captured unless changed here or refreshed on purpose.
 */
@Component({
  selector: 'bf-item-dialog',
  imports: [
    ReactiveFormsModule,
    TextFieldModule,
    MaterialPicker,
    MatAutocompleteModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-dialog.html',
  styleUrl: './item-dialog.scss',
})
export class ItemDialog {
  protected readonly data = inject<ItemDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(EstimatesApi);
  private readonly catalog = inject(CatalogApi);
  protected readonly internal = this.data.estimate.internal;
  protected readonly usageModes = USAGE_MODES;
  protected readonly usageLabels = USAGE_MODE_LABELS;
  protected readonly basisLabels = RATE_BASIS_LABELS;
  protected readonly sourceLabels = PRICE_SOURCE_LABELS;
  protected readonly sections = this.data.estimate.revision.sections;

  protected readonly units = toSignal(
    inject(SettingsApi)
      .units()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  protected readonly laborCategories = toSignal(
    this.catalog.laborCategories().pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  protected readonly rateCards = toSignal(this.catalog.rateCards().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  /** New items start from the norm library. */
  protected readonly source = signal<'template' | 'custom'>(this.data.item ? 'custom' : 'template');

  // Norm library search -------------------------------------------------------------------
  protected readonly templateSearch = new FormControl<string | WorkItemTemplateSummary>('', {
    nonNullable: true,
  });
  protected readonly template = signal<WorkItemTemplateSummary | null>(null);
  private readonly templateTerm = toSignal(
    this.templateSearch.valueChanges.pipe(
      map((v) => (typeof v === 'string' ? v : '')),
      debounceTime(250),
      distinctUntilChanged(),
    ),
    { initialValue: '' },
  );
  protected readonly templateOptions = rxResource({
    params: () => this.templateTerm().trim(),
    stream: ({ params }) =>
      this.catalog
        .templates({
          page: 1,
          pageSize: 20,
          filters: { ...(params ? { search: params } : {}), active: 'true' },
        })
        .pipe(
          map((r) => r.data),
          catchError(() => of([])),
        ),
  });
  protected readonly displayTemplate = (t: WorkItemTemplateSummary | string | null): string =>
    typeof t === 'string' ? t : t ? `${t.code} ${t.name}` : '';

  // The item form -------------------------------------------------------------------------
  private readonly item = this.data.item;
  protected readonly form = new FormGroup({
    sectionId: new FormControl(this.data.sectionId, { nonNullable: true }),
    code: new FormControl(this.item?.code ?? '', {
      nonNullable: true,
      validators: Validators.maxLength(30),
    }),
    name: new FormControl(this.item?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
    description: new FormControl(this.item?.description ?? '', { nonNullable: true }),
    unitId: new FormControl(this.item?.unitId ?? '', {
      nonNullable: true,
      validators: Validators.required,
    }),
    quantity: new FormControl(decimalToInput(this.item?.quantity ?? '1'), {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4, { positive: true })],
    }),
    pricingMode: new FormControl<PricingMode>(this.item?.pricingMode ?? 'components', {
      nonNullable: true,
    }),
    unitAdditionalCost: new FormControl(decimalToInput(this.item?.unitAdditionalCost ?? '0'), {
      nonNullable: true,
      validators: decimalValidator(4),
    }),
    unitMaterialCost: new FormControl(decimalToInput(this.item?.unitMaterialCost ?? '0'), {
      nonNullable: true,
      validators: decimalValidator(4),
    }),
    unitLaborCost: new FormControl(decimalToInput(this.item?.unitLaborCost ?? '0'), {
      nonNullable: true,
      validators: decimalValidator(4),
    }),
    unitMachineCost: new FormControl(decimalToInput(this.item?.unitMachineCost ?? '0'), {
      nonNullable: true,
      validators: decimalValidator(4),
    }),
    laborHoursPerUnit: new FormControl(decimalToInput(this.item?.laborHoursPerUnit ?? '0'), {
      nonNullable: true,
      validators: decimalValidator(6),
    }),
    notes: new FormControl(this.item?.notes ?? '', { nonNullable: true }),
    materials: new FormArray<MaterialForm>(
      (this.item?.materials ?? []).map((m) =>
        this.materialForm({
          free: !m.materialId,
          material: m.materialId
            ? { id: m.materialId, sku: m.sku ?? '', name: m.name, unitCode: m.unitCode }
            : null,
          name: m.name,
          unitCode: m.unitCode,
          normQty: m.normQty,
          wastePct: m.wastePct,
          unitPrice: m.unitPrice ?? '',
        }),
      ),
    ),
    labor: new FormArray<LaborForm>(
      (this.item?.labor ?? []).map((l) =>
        this.laborForm(l.laborCategoryId, l.normHours, l.hourlyRate ?? ''),
      ),
    ),
    equipment: new FormArray<EquipmentForm>(
      (this.item?.equipment ?? []).map((e) =>
        this.equipmentForm(e.rateCardId, e.usageMode, e.usageQty, e.rate ?? ''),
      ),
    ),
  });
  /** Template mode asks for the section and quantity only. */
  protected readonly templateForm = new FormGroup({
    sectionId: new FormControl(this.data.sectionId, { nonNullable: true }),
    quantity: new FormControl('1', {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4, { positive: true })],
    }),
  });
  private readonly ref = inject(MatDialogRef);
  protected readonly state = new DialogSaveState<CostEstimate>(this.form, this.ref);
  protected readonly templateState = new DialogSaveState<CostEstimate>(this.templateForm, this.ref);
  protected readonly mode = toSignal(this.form.controls.pricingMode.valueChanges, {
    initialValue: this.form.controls.pricingMode.value,
  });
  private readonly unitIdValue = toSignal(this.form.controls.unitId.valueChanges, {
    initialValue: this.form.controls.unitId.value,
  });
  protected readonly unitSymbol = computed(
    () => this.units().find((u) => u.id === this.unitIdValue())?.symbol ?? '',
  );

  /** Captured prices of the lines being edited, shown for reference. */
  protected readonly captured = this.item?.materials ?? [];

  protected get materials(): FormArray<MaterialForm> {
    return this.form.controls.materials;
  }
  protected get labor(): FormArray<LaborForm> {
    return this.form.controls.labor;
  }
  protected get equipment(): FormArray<EquipmentForm> {
    return this.form.controls.equipment;
  }

  private materialForm(v: {
    free: boolean;
    material: MaterialRef | null;
    name: string;
    unitCode: string;
    normQty: string;
    wastePct: string;
    unitPrice: string;
  }): MaterialForm {
    return new FormGroup({
      free: new FormControl(v.free, { nonNullable: true }),
      materialId: new FormControl<MaterialRef | null>(
        v.material,
        v.free ? [] : [Validators.required],
      ),
      name: new FormControl(v.name, {
        nonNullable: true,
        validators: v.free ? [Validators.required, Validators.maxLength(300)] : [],
      }),
      unitCode: new FormControl(v.unitCode, {
        nonNullable: true,
        validators: v.free ? [Validators.required, Validators.maxLength(20)] : [],
      }),
      normQty: new FormControl(decimalToInput(v.normQty), {
        nonNullable: true,
        validators: norm(),
      }),
      wastePct: new FormControl(decimalToInput(v.wastePct), {
        nonNullable: true,
        validators: decimalValidator(4, { max100: true }),
      }),
      unitPrice: new FormControl(decimalToInput(v.unitPrice), {
        nonNullable: true,
        validators: decimalValidator(4),
      }),
    });
  }

  private laborForm(categoryId: string | null, hours: string, rate: string): LaborForm {
    return new FormGroup({
      laborCategoryId: new FormControl(categoryId, Validators.required),
      normHours: new FormControl(decimalToInput(hours), { nonNullable: true, validators: norm() }),
      hourlyRate: new FormControl(decimalToInput(rate), {
        nonNullable: true,
        validators: decimalValidator(4),
      }),
    });
  }

  private equipmentForm(
    rateCardId: string | null,
    mode: UsageMode,
    qty: string,
    rate: string,
  ): EquipmentForm {
    return new FormGroup({
      rateCardId: new FormControl(rateCardId, Validators.required),
      usageMode: new FormControl<UsageMode>(mode, { nonNullable: true }),
      usageQty: new FormControl(decimalToInput(qty), { nonNullable: true, validators: norm() }),
      rate: new FormControl(decimalToInput(rate), {
        nonNullable: true,
        validators: decimalValidator(4),
      }),
    });
  }

  protected addMaterial(free: boolean): void {
    this.materials.push(
      this.materialForm({
        free,
        material: null,
        name: '',
        unitCode: '',
        normQty: '1',
        wastePct: '0',
        unitPrice: '',
      }),
    );
  }

  protected addLabor(): void {
    this.labor.push(this.laborForm(null, '1', ''));
  }

  protected addEquipment(): void {
    this.equipment.push(this.equipmentForm(null, 'per_unit', '1', ''));
  }

  protected materialUnit(i: number): string {
    const g = this.materials.at(i).getRawValue();
    return g.free ? g.unitCode : (g.materialId?.unitCode ?? '');
  }

  protected chooseTemplate(t: WorkItemTemplateSummary): void {
    this.template.set(t);
  }

  protected rateCardBasis(id: string | null): string {
    const card = this.rateCards().find((c) => c.id === id);
    return card ? this.basisLabels[card.rateBasis] : '';
  }

  protected save(): void {
    if (this.source() === 'template' && !this.item) {
      const t = this.template();
      if (!t) {
        this.templateState.error.set($localize`Válassz normatételt a listából.`);
        return;
      }
      const tv = this.templateForm.getRawValue();
      this.templateState.run(() =>
        this.api.addItem(this.data.estimate.id, {
          version: this.data.estimate.revision.version,
          sectionId: tv.sectionId,
          quantity: parseDecimalInput(tv.quantity) ?? '',
          templateId: t.id,
        }),
      );
      return;
    }

    const v = this.form.getRawValue();
    const base = {
      version: this.data.estimate.revision.version,
      sectionId: v.sectionId,
      quantity: parseDecimalInput(v.quantity) ?? '',
    };
    const body: SaveItemRequest = {
      ...base,
      code: v.code.trim() || null,
      name: v.name.trim(),
      description: v.description.trim() || null,
      unitId: v.unitId,
      pricingMode: v.pricingMode,
      notes: v.notes.trim() || null,
      unitAdditionalCost: parseDecimalInput(v.unitAdditionalCost || '0') ?? '0',
    };
    if (v.pricingMode === 'manual') {
      body.unitMaterialCost = parseDecimalInput(v.unitMaterialCost || '0') ?? '0';
      body.unitLaborCost = parseDecimalInput(v.unitLaborCost || '0') ?? '0';
      body.unitMachineCost = parseDecimalInput(v.unitMachineCost || '0') ?? '0';
      body.laborHoursPerUnit = parseDecimalInput(v.laborHoursPerUnit || '0') ?? '0';
    }
    // Component lines are always sent (an emptied list removes them); a price is sent
    // only when edited here, so captured prices are kept otherwise.
    body.materials = this.materials.controls.map((g): EstimateMaterialInput => {
      const m = g.getRawValue();
      const price = g.controls.unitPrice.dirty ? parseDecimalInput(m.unitPrice) : undefined;
      return {
        ...(m.free
          ? { materialId: null, name: m.name.trim(), unitCode: m.unitCode.trim() }
          : { materialId: m.materialId?.id ?? null }),
        normQty: parseDecimalInput(m.normQty) ?? '',
        wastePct: parseDecimalInput(m.wastePct || '0') ?? '0',
        ...(price ? { unitPrice: price } : {}),
      };
    });
    body.labor = this.labor.controls.map((g): EstimateLaborInput => {
      const l = g.getRawValue();
      const rate = g.controls.hourlyRate.dirty ? parseDecimalInput(l.hourlyRate) : undefined;
      return {
        laborCategoryId: l.laborCategoryId,
        normHours: parseDecimalInput(l.normHours) ?? '',
        ...(rate ? { hourlyRate: rate } : {}),
      };
    });
    body.equipment = this.equipment.controls.map((g): EstimateEquipmentInput => {
      const e = g.getRawValue();
      const rate = g.controls.rate.dirty ? parseDecimalInput(e.rate) : undefined;
      return {
        rateCardId: e.rateCardId,
        usageMode: e.usageMode,
        usageQty: parseDecimalInput(e.usageQty) ?? '',
        ...(rate ? { rate } : {}),
      };
    });

    this.state.run(() =>
      this.item
        ? this.api.updateItem(this.data.estimate.id, this.item.id, body)
        : this.api.addItem(this.data.estimate.id, body),
    );
  }
}
