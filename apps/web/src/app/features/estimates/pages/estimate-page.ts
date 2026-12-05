import type { ComponentType } from '@angular/cdk/portal';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  hasPermission,
  type CostAddition,
  type CostEstimate,
  type EstimateItem,
  type EstimateSection,
  type EstimateStatus,
  type Quotation,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import type { Observable } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { EstimatesApi } from '../data-access/estimates.api';
import { AdditionsDialog } from '../ui/additions-dialog';
import {
  ADDITION_BASE_LABELS,
  ESTIMATE_STATUS_COLORS,
  ESTIMATE_STATUS_LABELS,
} from '../ui/estimate-labels';
import { EstimateSettingsDialog } from '../ui/estimate-settings-dialog';
import { GenerateQuotationDialog } from '../ui/generate-quotation-dialog';
import { ItemDialog, type ItemDialogData } from '../ui/item-dialog';
import { SectionDialog, type SectionDialogData } from '../ui/section-dialog';

@Component({
  selector: 'bf-estimate-page',
  imports: [
    DatePipe,
    DecimalPipe,
    MoneyPipe,
    RouterLink,
    PageHeader,
    StatusChip,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './estimate-page.html',
  styleUrls: ['../../../shared/ui/detail-page.scss', './estimate-page.scss'],
})
export class EstimatePage {
  /** Route parameter. */
  readonly id = input.required<string>();
  /** Query parameter: a revision other than the current one. */
  readonly rev = input<string>();

  private readonly api = inject(EstimatesApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly grants = inject(Store).selectSignal(selectPermissions);

  protected readonly baseLabels = ADDITION_BASE_LABELS;
  protected readonly can = computed(() => {
    const g = this.grants();
    return {
      create: hasPermission(g, 'cost-estimation.create'),
      update: hasPermission(g, 'cost-estimation.update'),
      finalize: hasPermission(g, 'cost-estimation.finalize'),
      internal: hasPermission(g, 'cost-estimation.view-internal'),
      quote: hasPermission(g, 'quotations.create'),
    };
  });

  protected readonly estimate = rxResource({
    params: () => ({ id: this.id(), rev: this.rev() }),
    stream: ({ params }) => this.api.get(params.id, params.rev),
  });
  protected readonly e = computed(() => this.estimate.value());
  protected readonly isCurrent = computed(() => {
    const e = this.e();
    return !!e && e.revision.id === e.currentRevisionId;
  });
  protected readonly editable = computed(
    () => this.isCurrent() && this.e()?.revision.status === 'draft' && this.can().update,
  );
  protected readonly neverFinalized = computed(() =>
    (this.e()?.revisions ?? []).every((r) => !r.finalizedAt),
  );
  protected readonly itemCount = computed(() =>
    (this.e()?.revision.sections ?? []).reduce((n, s) => n + s.items.length, 0),
  );
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected statusName(s: EstimateStatus): string {
    return ESTIMATE_STATUS_LABELS[s];
  }

  protected statusColor(s: EstimateStatus): string {
    return ESTIMATE_STATUS_COLORS[s];
  }

  protected additionsBefore(e: CostEstimate): CostAddition[] {
    return e.revision.additions.filter((a) => a.costClass !== 'profit');
  }

  protected profits(e: CostEstimate): CostAddition[] {
    return e.revision.additions.filter((a) => a.costClass === 'profit');
  }

  /** "Anyag 3 · 23,75 óra": what an item is made of, for the second line. */
  protected composition(item: EstimateItem): string {
    if (item.pricingMode === 'manual') return $localize`kézi egységköltség`;
    const parts: string[] = [];
    if (item.materials.length) parts.push($localize`${item.materials.length} anyag`);
    if (item.labor.length) parts.push($localize`${item.labor.length} munkanem`);
    if (item.equipment.length) parts.push($localize`${item.equipment.length} gép`);
    return parts.join(' · ') || $localize`nincs normája`;
  }

  // Dialogs -------------------------------------------------------------------------------

  private openForResult<T, D>(component: ComponentType<T>, data: D, width: string) {
    return this.dialog
      .open<T, D, CostEstimate>(component, { data, width, maxWidth: '96vw', autoFocus: false })
      .afterClosed();
  }

  protected editSettings(e: CostEstimate): void {
    this.openForResult(EstimateSettingsDialog, e, '560px').subscribe((saved) => {
      if (saved) this.applied(saved, $localize`Mentve.`);
    });
  }

  protected addSection(e: CostEstimate): void {
    this.openForResult<SectionDialog, SectionDialogData>(
      SectionDialog,
      { estimateId: e.id, version: e.revision.version },
      '520px',
    ).subscribe((saved) => {
      if (saved) this.applied(saved, $localize`Fejezet hozzáadva.`);
    });
  }

  protected editSection(e: CostEstimate, section: EstimateSection): void {
    this.openForResult<SectionDialog, SectionDialogData>(
      SectionDialog,
      { estimateId: e.id, version: e.revision.version, section },
      '520px',
    ).subscribe((saved) => {
      if (saved) this.applied(saved, $localize`Mentve.`);
    });
  }

  protected addItem(e: CostEstimate, section: EstimateSection): void {
    this.openForResult<ItemDialog, ItemDialogData>(
      ItemDialog,
      { estimate: e, sectionId: section.id },
      '960px',
    ).subscribe((saved) => {
      if (saved) this.applied(saved, $localize`Tétel hozzáadva, összegek újraszámolva.`);
    });
  }

  /** Row click or Enter opens the item, unless it came from the row's own menu button. */
  protected rowActivated(event: Event, e: CostEstimate, item: EstimateItem): void {
    if ((event.target as HTMLElement | null)?.closest('button')) return;
    this.editItem(e, item);
  }

  protected editItem(e: CostEstimate, item: EstimateItem): void {
    if (!this.editable()) return;
    this.openForResult<ItemDialog, ItemDialogData>(
      ItemDialog,
      { estimate: e, sectionId: item.sectionId, item },
      '960px',
    ).subscribe((saved) => {
      if (saved) this.applied(saved, $localize`Mentve, összegek újraszámolva.`);
    });
  }

  protected editAdditions(e: CostEstimate): void {
    this.openForResult(AdditionsDialog, e, '1000px').subscribe((saved) => {
      if (saved) this.applied(saved, $localize`Mentve, összegek újraszámolva.`);
    });
  }

  // Changes -------------------------------------------------------------------------------

  protected moveSection(e: CostEstimate, section: EstimateSection, direction: 'up' | 'down'): void {
    this.run(
      this.api.moveSection(e.id, section.id, { version: e.revision.version, direction }),
      null,
    );
  }

  protected moveItem(e: CostEstimate, item: EstimateItem, direction: 'up' | 'down'): void {
    this.run(this.api.moveItem(e.id, item.id, { version: e.revision.version, direction }), null);
  }

  protected removeSection(e: CostEstimate, section: EstimateSection): void {
    confirmAction(this.dialog, {
      title: $localize`Fejezet törlése`,
      message: section.items.length
        ? $localize`A(z) „${section.name}” fejezet és ${section.items.length} tétele törlődik.`
        : $localize`A(z) „${section.name}” fejezet törlődik.`,
      confirm: $localize`Törlés`,
    }).subscribe((ok) => {
      if (ok)
        this.run(
          this.api.removeSection(e.id, section.id, e.revision.version),
          $localize`Fejezet törölve.`,
        );
    });
  }

  protected removeItem(e: CostEstimate, item: EstimateItem): void {
    confirmAction(this.dialog, {
      title: $localize`Tétel törlése`,
      message: $localize`A(z) „${item.name}” tétel törlődik.`,
      confirm: $localize`Törlés`,
    }).subscribe((ok) => {
      if (ok)
        this.run(this.api.removeItem(e.id, item.id, e.revision.version), $localize`Tétel törölve.`);
    });
  }

  protected refreshPrices(e: CostEstimate): void {
    confirmAction(this.dialog, {
      title: $localize`Árak frissítése`,
      message: $localize`A katalógusból és szállítói árakból vett anyagárak, az óradíjak és a gépdíjak a mai értékre frissülnek. A kézzel megadott árak nem változnak.`,
      confirm: $localize`Frissítés`,
    }).subscribe((ok) => {
      if (ok)
        this.run(
          this.api.refreshPrices(e.id, {
            version: e.revision.version,
            materials: true,
            labor: true,
            equipment: true,
          }),
          $localize`Árak frissítve, összegek újraszámolva.`,
        );
    });
  }

  protected finalize(e: CostEstimate): void {
    confirmAction(this.dialog, {
      title: $localize`Véglegesítés`,
      message: $localize`Véglegesítés után ez a változat nem módosítható, az árak rögzülnek. Módosításhoz új változatot kell indítani.`,
      confirm: $localize`Véglegesítés`,
    }).subscribe((ok) => {
      if (ok)
        this.run(
          this.api.finalize(e.id, e.revision.version),
          $localize`Költségvetés véglegesítve.`,
        );
    });
  }

  protected revise(e: CostEstimate): void {
    this.run(this.api.revise(e.id), $localize`Új változat indult tervezetként.`);
  }

  protected archive(e: CostEstimate): void {
    confirmAction(this.dialog, {
      title: $localize`Archiválás`,
      message: $localize`Az archivált költségvetés megmarad, de nem lesz aktív.`,
      confirm: $localize`Archiválás`,
    }).subscribe((ok) => {
      if (ok) this.run(this.api.archive(e.id), $localize`Archiválva.`);
    });
  }

  protected generateQuotation(e: CostEstimate): void {
    this.dialog
      .open<GenerateQuotationDialog, CostEstimate, Quotation>(GenerateQuotationDialog, {
        data: e,
        width: '640px',
        maxWidth: '96vw',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((q) => {
        if (!q) return;
        this.snackBar.open($localize`Ajánlat készült: ${q.quotationNo}`, undefined, {
          duration: 3000,
        });
        void this.router.navigate(['/quotations', q.id]);
      });
  }

  protected duplicate(e: CostEstimate): void {
    this.busy.set(true);
    this.api.duplicate(e.id, this.isCurrent() ? undefined : e.revision.id).subscribe({
      next: (copy) => {
        this.busy.set(false);
        this.snackBar.open($localize`Másolat készült: ${copy.estimateNo}`, undefined, {
          duration: 3000,
        });
        void this.router.navigate(['/estimates', copy.id]);
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  protected remove(e: CostEstimate): void {
    confirmAction(this.dialog, {
      title: $localize`Költségvetés törlése`,
      message: $localize`A(z) ${e.estimateNo} tervezet törlődik.`,
      confirm: $localize`Törlés`,
    }).subscribe((ok) => {
      if (!ok) return;
      this.busy.set(true);
      this.api.remove(e.id).subscribe({
        next: () => {
          this.snackBar.open($localize`Törölve.`, undefined, { duration: 3000 });
          void this.router.navigate(['/estimates']);
        },
        error: (error: unknown) => this.fail(error),
      });
    });
  }

  protected download(e: CostEstimate, kind: 'external' | 'internal' | 'xlsx'): void {
    const revisionId = this.isCurrent() ? undefined : e.revision.id;
    const request =
      kind === 'xlsx' ? this.api.xlsx(e.id, revisionId) : this.api.pdf(e.id, kind, revisionId);
    const suffix = kind === 'internal' ? '-belso.pdf' : kind === 'xlsx' ? '.xlsx' : '.pdf';
    this.busy.set(true);
    request.subscribe({
      next: (blob) => {
        this.busy.set(false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${e.estimateNo}-v${e.revision.revisionNo}${suffix}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  protected showRevision(revisionId: string): void {
    const e = this.e();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { rev: revisionId === e?.currentRevisionId ? null : revisionId },
      replaceUrl: true,
    });
  }

  private run(request: Observable<CostEstimate>, done: string | null): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: (e) => this.applied(e, done),
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(generalErrorMessage(error));
        // A stale version means someone else changed it: show their version.
        if ((error as { status?: number }).status === 409) this.estimate.reload();
      },
    });
  }

  private applied(e: CostEstimate, done: string | null): void {
    this.busy.set(false);
    this.error.set(null);
    this.estimate.set(e);
    if (this.rev() && e.revision.id === e.currentRevisionId) this.showRevision(e.currentRevisionId);
    if (done) this.snackBar.open(done, undefined, { duration: 3000 });
  }

  private fail(error: unknown): void {
    this.busy.set(false);
    this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 });
  }
}
