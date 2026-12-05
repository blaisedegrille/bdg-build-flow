import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { generalErrorMessage } from '../../../core/api/problem';
import { PageHeader } from '../../../shared/ui/page-header';
import { ReportsApi } from '../data-access/reports.api';
import { REPORT_GROUP_LABELS, REPORT_GROUP_ORDER } from '../ui/report-format';

/** Riportok: the reports this user may run, by topic. */
@Component({
  selector: 'bf-reports-page',
  imports: [PageHeader, RouterLink, MatIconModule, MatProgressBarModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bf-page-header
      i18n-title
      title="Riportok"
      i18n-subtitle
      subtitle="Kimutatások időszakra szűrve, Excelbe vagy CSV-be menthetők."
    />
    @if (reports.isLoading()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }
    @for (g of groups(); track g.group) {
      <section>
        <h2>{{ g.label }}</h2>
        <div class="grid">
          @for (r of g.reports; track r.key) {
            <a class="report" [routerLink]="['/reports', r.key]">
              <strong>{{ r.title }}</strong>
              <span>{{ r.description }}</span>
            </a>
          }
        </div>
      </section>
    } @empty {
      @if (!reports.isLoading() && !error()) {
        <p class="secondary" i18n>Nincs elérhető riport.</p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    section {
      margin-bottom: 24px;
    }
    h2 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 8px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 12px;
    }
    .report {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 14px 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      background: var(--mat-sys-surface);
      color: inherit;
      text-decoration: none;
      span {
        color: var(--mat-sys-on-surface-variant);
        font: var(--mat-sys-body-small);
      }
    }
    .report:hover,
    .report:focus-visible {
      border-color: var(--mat-sys-primary);
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class ReportsPage {
  private readonly api = inject(ReportsApi);
  protected readonly reports = rxResource({ stream: () => this.api.list() });
  protected readonly groups = computed(() => {
    const list = this.reports.value() ?? [];
    return REPORT_GROUP_ORDER.map((group) => ({
      group,
      label: REPORT_GROUP_LABELS[group],
      reports: list.filter((r) => r.group === group),
    })).filter((g) => g.reports.length > 0);
  });
  protected readonly error = computed(() => {
    const e = this.reports.error();
    return e ? generalErrorMessage(e) : null;
  });
}
