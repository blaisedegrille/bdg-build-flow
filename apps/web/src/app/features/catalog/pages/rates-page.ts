import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { Router } from '@angular/router';
import {
  type EquipmentRateCard,
  type LaborCategory,
  type WorkCategory,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { generalErrorMessage } from '../../../core/api/problem';
import { MoneyPipe } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { CatalogApi } from '../data-access/catalog.api';
import { RATE_BASIS_LABELS } from '../ui/catalog-labels';
import { LaborCategoryDialog, type LaborCategoryDialogData } from '../ui/labor-category-dialog';
import { RateCardDialog } from '../ui/rate-card-dialog';
import { treeOptions } from '../ui/tree-options';
import { WorkCategoryDialog, type WorkCategoryDialogData } from '../ui/work-category-dialog';

const TABS = ['labor', 'equipment', 'work-categories'] as const;
type Tab = (typeof TABS)[number];

/** Labor categories with hourly rates, equipment rate cards and work categories. */
@Component({
  selector: 'bf-rates-page',
  imports: [
    MoneyPipe,
    PageHeader,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTableModule,
    MatTabsModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rates-page.html',
  styleUrl: '../../../shared/ui/list-page.scss',
  styles: `
    .tab-toolbar {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding: 16px 0 12px;
    }
    .indent {
      display: inline-block;
    }
  `,
})
export class RatesPage {
  private readonly api = inject(CatalogApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canManage = computed(() =>
    hasPermission(this.grants(), 'cost-estimation.manage-library'),
  );
  protected readonly showRates = computed(() =>
    hasPermission(this.grants(), 'cost-estimation.view-internal'),
  );

  readonly tab = input<string | undefined>();
  protected readonly tabIndex = computed(() => Math.max(0, TABS.indexOf(this.tab() as Tab)));

  protected readonly labor = rxResource({ stream: () => this.api.laborCategories() });
  protected readonly cards = rxResource({ stream: () => this.api.rateCards() });
  protected readonly categories = rxResource({ stream: () => this.api.workCategories() });
  protected readonly categoryRows = computed(() =>
    treeOptions(this.categories.value() ?? [], (c) => `${c.code} ${c.name}`),
  );
  protected readonly laborColumns = computed(() =>
    this.showRates() ? ['name', 'rate', 'status'] : ['name', 'status'],
  );
  protected readonly cardColumns = computed(() =>
    this.showRates() ? ['name', 'rate', 'status'] : ['name', 'basis', 'status'],
  );
  protected readonly categoryColumns = ['name', 'templates', 'status'];
  protected readonly basisLabels: Record<string, string> = RATE_BASIS_LABELS;

  protected readonly error = computed(() => {
    const error = this.labor.error() ?? this.cards.error() ?? this.categories.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected onTab(index: number): void {
    void this.router.navigate([], {
      queryParams: { tab: index === 0 ? null : TABS[index] },
      replaceUrl: true,
    });
  }

  protected openLabor(category: LaborCategory | null): void {
    if (!this.canManage()) return;
    this.dialog
      .open<LaborCategoryDialog, LaborCategoryDialogData, LaborCategory | boolean>(
        LaborCategoryDialog,
        {
          data: { category, showRates: this.showRates() },
          width: '600px',
          maxWidth: '95vw',
        },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result) this.done(() => this.labor.reload());
      });
  }

  protected openCard(card: EquipmentRateCard | null): void {
    if (!this.canManage() || !this.showRates()) return;
    this.dialog
      .open<RateCardDialog, EquipmentRateCard | null, EquipmentRateCard>(RateCardDialog, {
        data: card,
        width: '560px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) this.done(() => this.cards.reload());
      });
  }

  protected openCategory(category: WorkCategory | null): void {
    if (!this.canManage()) return;
    this.dialog
      .open<WorkCategoryDialog, WorkCategoryDialogData, WorkCategory>(WorkCategoryDialog, {
        data: { category, all: this.categories.value() ?? [] },
        width: '560px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) this.done(() => this.categories.reload());
      });
  }

  protected removeCategory(event: Event, category: WorkCategory): void {
    event.stopPropagation();
    confirmAction(this.dialog, {
      title: $localize`Munkakategória törlése`,
      message: $localize`Biztosan törlöd: ${category.code}:code: ${category.name}:name:?`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.removeWorkCategory(category.id).subscribe({
        next: () => this.done(() => this.categories.reload(), $localize`Törölve.`),
        error: (error: unknown) =>
          this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 }),
      });
    });
  }

  private done(reload: () => void, message = $localize`Mentve.`): void {
    reload();
    this.snackBar.open(message, undefined, { duration: 3000 });
  }
}
