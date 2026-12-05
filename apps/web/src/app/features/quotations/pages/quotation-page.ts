import { TextFieldModule } from '@angular/cdk/text-field';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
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
import {
  type AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
  type ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  DISCOUNT_TYPES,
  QUOTATION_ITEM_CATEGORIES,
  type DiscountType,
  type Quotation,
  type QuotationItem,
  type QuotationItemCategory,
  type QuotationItemInput,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { type Observable, catchError, of } from 'rxjs';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import {
  DecimalPipe,
  MoneyPipe,
  decimalToInput,
  parseDecimalInput,
} from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import {
  QUOTATION_ITEM_CATEGORY_LABELS,
  QUOTATION_KIND_LABELS,
  QUOTATION_STATUS_COLORS,
  QUOTATION_STATUS_LABELS,
} from '../../../shared/ui/labels';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { SettingsApi } from '../../settings/data-access/settings.api';
import { QuotationsApi } from '../data-access/quotations.api';
import { DecisionDialog, type DecisionDialogData } from '../ui/decision-dialog';

/** A typed decimal: comma or point, at most `scale` decimals; `positive` refuses zero. */
export function decimalValidator(
  scale: number,
  opts: { positive?: boolean; max100?: boolean } = {},
): ValidatorFn {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const text = control.value ?? '';
    if (text.trim() === '') return null;
    const value = parseDecimalInput(text, scale);
    if (value === null) return { decimal: true };
    if (opts.positive && /^0+(\.0+)?$/.test(value)) return { positive: true };
    if (opts.max100 && !/^(100(\.0+)?|\d{1,2}(\.\d+)?)$/.test(value)) return { max100: true };
    return null;
  };
}

type ItemForm = FormGroup<{
  category: FormControl<QuotationItemCategory | null>;
  description: FormControl<string>;
  quantity: FormControl<string>;
  unitId: FormControl<string>;
  unitPrice: FormControl<string>;
  discountPercent: FormControl<string>;
  vatRateId: FormControl<string>;
}>;

function itemForm(
  item: Partial<QuotationItem> & { vatRateId?: string | null; unitId?: string | null },
): ItemForm {
  return new FormGroup({
    category: new FormControl<QuotationItemCategory | null>(item.category ?? null),
    description: new FormControl(item.description ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(2000)],
    }),
    quantity: new FormControl(decimalToInput(item.quantity ?? '1'), {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4, { positive: true })],
    }),
    unitId: new FormControl(item.unitId ?? '', {
      nonNullable: true,
      validators: Validators.required,
    }),
    unitPrice: new FormControl(decimalToInput(item.unitPrice ?? ''), {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4)],
    }),
    discountPercent: new FormControl(decimalToInput(item.discountPercent ?? '0'), {
      nonNullable: true,
      validators: [decimalValidator(4, { max100: true })],
    }),
    vatRateId: new FormControl(item.vatRateId ?? '', {
      nonNullable: true,
      validators: Validators.required,
    }),
  });
}

@Component({
  selector: 'bf-quotation-page',
  imports: [
    DatePipe,
    NgTemplateOutlet,
    TextFieldModule,
    DecimalPipe,
    MoneyPipe,
    RouterLink,
    ReactiveFormsModule,
    PageHeader,
    StatusChip,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quotation-page.html',
  styleUrls: ['../../../shared/ui/detail-page.scss', './quotation-page.scss'],
})
export class QuotationPage {
  /** Route parameter. */
  readonly id = input.required<string>();
  /** Query parameter: a revision other than the current one. */
  readonly rev = input<string>();

  private readonly api = inject(QuotationsApi);
  private readonly settings = inject(SettingsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly grants = inject(Store).selectSignal(selectPermissions);

  protected readonly statusLabels = QUOTATION_STATUS_LABELS;
  protected readonly statusColors = QUOTATION_STATUS_COLORS;
  protected readonly kindLabels = QUOTATION_KIND_LABELS;
  protected readonly categoryLabels = QUOTATION_ITEM_CATEGORY_LABELS;
  protected readonly categories = QUOTATION_ITEM_CATEGORIES;
  protected readonly discountTypes = DISCOUNT_TYPES;

  protected readonly can = computed(() => {
    const g = this.grants();
    return {
      update: hasPermission(g, 'quotations.update'),
      send: hasPermission(g, 'quotations.send'),
      approve: hasPermission(g, 'quotations.approve'),
      create: hasPermission(g, 'quotations.create'),
      remove: hasPermission(g, 'quotations.delete'),
    };
  });

  protected readonly quotation = rxResource({
    params: () => ({ id: this.id(), rev: this.rev() }),
    stream: ({ params }) => this.api.get(params.id, params.rev),
  });
  protected readonly units = toSignal(this.settings.units().pipe(catchError(() => of([]))), {
    initialValue: [],
  });
  protected readonly vatRates = toSignal(this.settings.vatRates().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  protected readonly q = computed(() => this.quotation.value());
  protected readonly revision = computed(() => this.q()?.revision);
  protected readonly isCurrent = computed(() => {
    const q = this.q();
    return !!q && q.revision.id === q.currentRevisionId;
  });
  protected readonly editable = computed(
    () => this.isCurrent() && this.revision()?.status === 'draft' && this.can().update,
  );
  protected readonly neverSent = computed(() =>
    (this.q()?.revisions ?? []).every((r) => !r.sentAt),
  );
  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly form = new FormGroup({
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
    description: new FormControl('', { nonNullable: true }),
    issueDate: new FormControl('', { nonNullable: true, validators: Validators.required }),
    validUntil: new FormControl('', { nonNullable: true, validators: Validators.required }),
    paymentTerms: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
    discountType: new FormControl<DiscountType>('none', { nonNullable: true }),
    discountValue: new FormControl('0', { nonNullable: true, validators: decimalValidator(4) }),
    items: new FormArray<ItemForm>([]),
  });
  /** Re-evaluated on every form change, for the "unsaved changes" hint. */
  private readonly formChanges = toSignal(this.form.valueChanges, { initialValue: null });
  protected readonly dirty = computed(() => {
    this.formChanges();
    return this.form.dirty;
  });

  constructor() {
    // Load the draft into the form whenever a new version arrives from the server.
    effect(() => {
      const q = this.q();
      if (!q) return;
      untracked(() => this.fillForm(q));
    });
  }

  protected get items(): FormArray<ItemForm> {
    return this.form.controls.items;
  }

  private fillForm(q: Quotation): void {
    const r = q.revision;
    this.form.controls.items.clear({ emitEvent: false });
    for (const item of r.items) this.items.push(itemForm(item), { emitEvent: false });
    this.form.reset(
      {
        title: r.title,
        description: r.description ?? '',
        issueDate: r.issueDate,
        validUntil: r.validUntil,
        paymentTerms: r.paymentTerms ?? '',
        notes: r.notes ?? '',
        discountType: r.discountType,
        discountValue: decimalToInput(r.discountValue),
        items: r.items.map((i) => ({
          category: i.category,
          description: i.description,
          quantity: decimalToInput(i.quantity),
          unitId: i.unitId ?? '',
          unitPrice: decimalToInput(i.unitPrice),
          discountPercent: decimalToInput(i.discountPercent),
          vatRateId: i.vatRateId ?? '',
        })),
      },
      { emitEvent: true },
    );
    this.formError.set(null);
  }

  protected addItem(): void {
    const last = this.items.at(this.items.length - 1)?.getRawValue();
    const defaultVat = this.vatRates().find((v) => v.kind === 'standard' && v.isActive)?.id ?? '';
    const defaultUnit = this.units().find((u) => u.code === 'db')?.id ?? '';
    this.items.push(
      itemForm({
        category: last?.category ?? null,
        vatRateId: last?.vatRateId || defaultVat,
        unitId: last?.unitId || defaultUnit,
        unitPrice: '',
      }),
    );
    this.form.markAsDirty();
  }

  protected removeItem(index: number): void {
    this.items.removeAt(index);
    this.form.markAsDirty();
  }

  protected moveItem(index: number, delta: -1 | 1): void {
    const target = index + delta;
    if (target < 0 || target >= this.items.length) return;
    const control = this.items.at(index);
    this.items.removeAt(index, { emitEvent: false });
    this.items.insert(target, control);
    this.form.markAsDirty();
  }

  protected save(): void {
    const q = this.q();
    if (!q) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.formError.set($localize`Javítsd a megjelölt mezőket.`);
      return;
    }
    const v = this.form.getRawValue();
    const items: QuotationItemInput[] = v.items.map((i) => ({
      category: i.category,
      description: i.description.trim(),
      quantity: parseDecimalInput(i.quantity)!,
      unitId: i.unitId,
      unitPrice: parseDecimalInput(i.unitPrice)!,
      discountPercent: parseDecimalInput(i.discountPercent || '0') ?? '0',
      vatRateId: i.vatRateId,
    }));
    this.run(
      this.api.update(q.id, {
        version: q.revision.version,
        title: v.title.trim(),
        description: v.description.trim() || null,
        notes: v.notes.trim() || null,
        paymentTerms: v.paymentTerms.trim() || null,
        issueDate: v.issueDate,
        validUntil: v.validUntil,
        discountType: v.discountType,
        discountValue:
          v.discountType === 'none' ? '0' : (parseDecimalInput(v.discountValue || '0') ?? '0'),
        items,
      }),
      $localize`Mentve, az összegek újraszámolva.`,
    );
  }

  protected send(q: Quotation): void {
    if (this.dirty()) {
      this.formError.set($localize`Előbb mentsd a változásokat.`);
      return;
    }
    confirmAction(this.dialog, {
      title: $localize`Ajánlat kiküldése`,
      message: $localize`Kiküldés után ez a változat zárolódik, a PDF archiválódik. Módosításhoz új változatot kell indítani.`,
      confirm: $localize`Kiküldés`,
    }).subscribe((ok) => {
      if (ok)
        this.run(
          this.api.send(q.id, q.revision.version),
          $localize`Ajánlat kiküldve, PDF archiválva.`,
        );
    });
  }

  protected revise(q: Quotation): void {
    this.run(
      this.api.revise(q.id, q.revision.version),
      $localize`Új változat indult tervezetként.`,
    );
  }

  protected decide(q: Quotation, decision: 'accepted' | 'rejected'): void {
    this.dialog
      .open<DecisionDialog, DecisionDialogData, { note: string | null }>(DecisionDialog, {
        data: { decision, quotationNo: q.quotationNo },
        width: '480px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((result) => {
        if (!result) return;
        this.run(
          this.api.decide(q.id, { version: q.revision.version, decision, note: result.note }),
          decision === 'accepted'
            ? $localize`Elfogadás rögzítve.`
            : $localize`Elutasítás rögzítve.`,
        );
      });
  }

  protected cancel(q: Quotation): void {
    confirmAction(this.dialog, {
      title: $localize`Tervezet visszavonása`,
      message: $localize`A tervezet visszavont állapotba kerül; később új változat indítható belőle.`,
      confirm: $localize`Visszavonás`,
    }).subscribe((ok) => {
      if (ok) this.run(this.api.cancel(q.id, q.revision.version), $localize`Tervezet visszavonva.`);
    });
  }

  protected remove(q: Quotation): void {
    confirmAction(this.dialog, {
      title: $localize`Ajánlat törlése`,
      message: $localize`Biztosan törlöd: ${q.quotationNo}:no: ${q.title}:title:?`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.remove(q.id).subscribe({
        next: () => {
          this.snackBar.open($localize`Ajánlat törölve.`, undefined, { duration: 3000 });
          void this.router.navigate(['/quotations']);
        },
        error: (error: unknown) => this.fail(error),
      });
    });
  }

  protected duplicate(q: Quotation): void {
    this.api.duplicate(q.id, q.revision.id).subscribe({
      next: (copy) => {
        this.snackBar.open($localize`Másolat készült: ${copy.quotationNo}:no:`, undefined, {
          duration: 3000,
        });
        void this.router.navigate(['/quotations', copy.id]);
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  protected downloadPdf(q: Quotation): void {
    this.busy.set(true);
    this.api.pdf(q.id, q.revision.id).subscribe({
      next: (blob) => {
        this.busy.set(false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${q.quotationNo}-v${q.revision.revisionNo}.pdf`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.fail(error);
      },
    });
  }

  protected showRevision(revisionId: string): void {
    const q = this.q();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { rev: revisionId === q?.currentRevisionId ? null : revisionId },
      replaceUrl: true,
    });
  }

  private run(request: Observable<Quotation>, done: string): void {
    this.busy.set(true);
    this.formError.set(null);
    request.subscribe({
      next: (q) => {
        this.busy.set(false);
        this.quotation.set(q);
        if (this.rev()) this.showRevision(q.currentRevisionId);
        this.snackBar.open(done, undefined, { duration: 3000 });
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const problem = problemOf(error);
        const unmatched = applyFieldErrors(this.form, problem);
        if (unmatched.length > 0) this.formError.set(unmatched.join(' '));
        else if (problem?.errors?.length)
          this.formError.set($localize`Javítsd a megjelölt mezőket.`);
        else this.formError.set(generalErrorMessage(error));
      },
    });
  }

  private fail(error: unknown): void {
    this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 });
  }

  protected unitLabel(id: string): string {
    return this.units().find((u) => u.id === id)?.symbol ?? '';
  }
}
