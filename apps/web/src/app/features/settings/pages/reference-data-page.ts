import { DatePipe, DecimalPipe } from '@angular/common';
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
import { hasPermission } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import type { ComponentType } from '@angular/cdk/portal';
import { generalErrorMessage } from '../../../core/api/problem';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { SettingsApi } from '../data-access/settings.api';
import { ProjectStatusDialog } from '../ui/project-status-dialog';
import { DIMENSION_LABELS, STATUS_CATEGORY_LABELS, VAT_KIND_LABELS } from '../ui/reference-labels';
import { UnitDialog } from '../ui/unit-dialog';
import { VatRateDialog } from '../ui/vat-rate-dialog';

const TABS = ['units', 'vat-rates', 'project-statuses'] as const;
type Tab = (typeof TABS)[number];

/** Units, VAT rates and project statuses. Records are deactivated, never deleted. */
@Component({
  selector: 'bf-reference-data-page',
  imports: [
    DatePipe,
    DecimalPipe,
    PageHeader,
    MatTabsModule,
    MatTableModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reference-data-page.html',
  styleUrls: ['../../../shared/ui/list-page.scss', './reference-data-page.scss'],
})
export class ReferenceDataPage {
  private readonly api = inject(SettingsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'settings.manage'));

  /** Query parameter, bound by the router (withComponentInputBinding). */
  readonly tab = input<string | undefined>();
  protected readonly tabIndex = computed(() => Math.max(0, TABS.indexOf(this.tab() as Tab)));

  protected readonly units = rxResource({ stream: () => this.api.units(true) });
  protected readonly vatRates = rxResource({ stream: () => this.api.vatRates(true) });
  protected readonly statuses = rxResource({ stream: () => this.api.projectStatuses(true) });

  // Table rows are untyped in templates, so the label maps are looked up by plain string.
  protected readonly dimensionLabels: Record<string, string> = DIMENSION_LABELS;
  protected readonly kindLabels: Record<string, string> = VAT_KIND_LABELS;
  protected readonly categoryLabels: Record<string, string> = STATUS_CATEGORY_LABELS;
  protected readonly unitColumns = ['name', 'symbol', 'dimension', 'allowsDecimal', 'status'];
  protected readonly vatColumns = ['label', 'rate', 'kind', 'validity', 'status'];
  protected readonly statusColumns = ['name', 'category', 'status'];

  protected readonly error = computed(() => {
    const error = this.units.error() ?? this.vatRates.error() ?? this.statuses.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected onTab(index: number): void {
    void this.router.navigate([], {
      queryParams: { tab: index === 0 ? null : TABS[index] },
      replaceUrl: true,
    });
  }

  protected openUnit(row: unknown): void {
    this.edit(UnitDialog, row, () => this.units.reload());
  }

  protected openVatRate(row: unknown): void {
    this.edit(VatRateDialog, row, () => this.vatRates.reload());
  }

  protected openStatus(row: unknown): void {
    this.edit(ProjectStatusDialog, row, () => this.statuses.reload());
  }

  private edit(component: ComponentType<unknown>, row: unknown, reload: () => void): void {
    if (!this.canManage()) return;
    this.dialog
      .open(component, { data: row ?? null, width: '520px', maxWidth: '95vw' })
      .afterClosed()
      .subscribe((saved) => {
        if (!saved) return;
        reload();
        this.snackBar.open($localize`Mentve.`, undefined, { duration: 3000 });
      });
  }
}
