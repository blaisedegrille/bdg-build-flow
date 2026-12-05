import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type {
  ReportColumn,
  ReportExportFormat,
  ReportQuery,
  ReportResult,
} from '@buildflow/contracts';
import { map } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { saveBlob } from '../../../shared/data/save-blob';
import { ProjectsApi } from '../../projects/data-access/projects.api';
import { ProjectPicker, type ProjectRef } from '../../projects/ui/project-picker';
import { ReportsApi } from '../data-access/reports.api';
import { formatReportValue, isNumeric } from '../ui/report-format';

/** One report: filters in the URL, the table with totals, Excel and CSV download. */
@Component({
  selector: 'bf-report-page',
  imports: [
    RouterLink,
    ProjectPicker,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a mat-button routerLink="/reports" class="back">
      <mat-icon svgIcon="arrow_back" />
      <ng-container i18n>Riportok</ng-container>
    </a>
    @if (result(); as r) {
      <h1>{{ r.info.title }}</h1>
      <p class="secondary lead">{{ r.info.description }}</p>
    }

    <div class="toolbar">
      @if (hasFilter('period')) {
        <mat-form-field subscriptSizing="dynamic">
          <mat-label i18n>Kezdete</mat-label>
          <input
            matInput
            type="date"
            [value]="result()?.from ?? query().from ?? ''"
            (change)="setParam('from', $any($event.target).value)"
          />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label i18n>Vége</mat-label>
          <input
            matInput
            type="date"
            [value]="result()?.to ?? query().to ?? ''"
            (change)="setParam('to', $any($event.target).value)"
          />
        </mat-form-field>
      }
      @if (hasFilter('project')) {
        <bf-project-picker class="project" [control]="project" />
        @if (project.value) {
          <button mat-button type="button" (click)="project.setValue(null)" i18n>
            Minden projekt
          </button>
        }
      }
      <span class="spacer"></span>
      <button
        mat-stroked-button
        type="button"
        (click)="download('xlsx')"
        [disabled]="!result() || downloading()"
      >
        <mat-icon svgIcon="download" />
        Excel
      </button>
      <button
        mat-stroked-button
        type="button"
        (click)="download('csv')"
        [disabled]="!result() || downloading()"
      >
        <mat-icon svgIcon="download" />
        CSV
      </button>
    </div>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }
    @if (result()?.truncated) {
      <p class="alert" role="status" i18n>
        Túl sok sor: csak az elsők látszanak. Szűkítsd az időszakot, vagy töltsd le Excelben.
      </p>
    }

    <div class="table-card">
      @if (report.isLoading() || downloading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      @if (result(); as r) {
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                @for (c of r.columns; track c.key) {
                  <th [class.num]="numeric(c)">{{ c.label }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of r.rows; track $index) {
                <tr>
                  @for (c of r.columns; track c.key) {
                    <td [class.num]="numeric(c)">{{ show(c, row[c.key] ?? null) }}</td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td class="empty" [attr.colspan]="r.columns.length" i18n>
                    Nincs adat a megadott szűrőkkel.
                  </td>
                </tr>
              }
            </tbody>
            @if (r.totals && r.rows.length > 0) {
              <tfoot>
                <tr>
                  @for (c of r.columns; track c.key; let first = $first) {
                    <td [class.num]="numeric(c)">
                      @if (first && !c.total) {
                        <ng-container i18n>Összesen</ng-container>
                      } @else if (c.total) {
                        {{ show(c, r.totals[c.key] ?? null) }}
                      }
                    </td>
                  }
                </tr>
              </tfoot>
            }
          </table>
        </div>
      }
    </div>
  `,
  styleUrls: ['../../../shared/ui/detail-page.scss'],
  styles: `
    :host {
      display: block;
    }
    h1 {
      font: var(--mat-sys-headline-small);
      margin: 0;
    }
    .lead {
      margin: 4px 0 16px;
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 12px;
      align-items: center;
      margin-bottom: 16px;
    }
    .project {
      width: 300px;
    }
    .spacer {
      flex: 1;
    }
    .table-card {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .table-scroll {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font: var(--mat-sys-body-medium);
    }
    th,
    td {
      padding: 10px 12px;
      text-align: left;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      white-space: nowrap;
    }
    th {
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
      white-space: normal;
      vertical-align: bottom;
    }
    td:not(.num) {
      max-width: 360px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    tfoot td {
      font-weight: 600;
      border-bottom: none;
      background: var(--mat-sys-surface-container);
    }
    .empty {
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
      padding: 32px;
    }
    tbody tr:hover {
      background: var(--mat-sys-surface-container-low);
    }
  `,
})
export class ReportPage {
  private readonly api = inject(ReportsApi);
  private readonly projects = inject(ProjectsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly key = toSignal(this.route.paramMap.pipe(map((p) => p.get('key') ?? '')), {
    initialValue: '',
  });
  protected readonly query = toSignal(
    this.route.queryParamMap.pipe(
      map((p): ReportQuery => ({
        from: p.get('from') ?? undefined,
        to: p.get('to') ?? undefined,
        projectId: p.get('projectId') ?? undefined,
      })),
    ),
    { initialValue: {} as ReportQuery },
  );

  protected readonly report = rxResource({
    params: () => ({ key: this.key(), query: this.query() }),
    stream: ({ params }) => this.api.run(params.key, params.query),
  });
  /** The last good result stays on screen while the next one loads. */
  private readonly last = signal<ReportResult | null>(null);
  protected readonly result = computed(() => this.report.value() ?? this.last());
  protected readonly error = computed(() => {
    const e = this.report.error();
    return e ? generalErrorMessage(e) : null;
  });
  protected readonly downloading = signal(false);
  protected readonly project = new FormControl<ProjectRef | null>(null);

  constructor() {
    effect(() => {
      const r = this.report.value();
      if (r) this.last.set(r);
    });
    // A project id in the URL: show its name in the picker.
    const projectId = this.route.snapshot.queryParamMap.get('projectId');
    if (projectId) {
      this.projects.get(projectId).subscribe({
        next: (p) =>
          this.project.setValue(
            { id: p.id, projectNo: p.projectNo, name: p.name },
            { emitEvent: false },
          ),
        error: () => undefined,
      });
    }
    this.project.valueChanges.subscribe((p) => this.setParam('projectId', p?.id ?? ''));
  }

  protected hasFilter(filter: 'period' | 'project'): boolean {
    return this.result()?.info.filters.includes(filter) ?? false;
  }

  protected numeric(c: ReportColumn): boolean {
    return isNumeric(c.type);
  }

  protected show(c: ReportColumn, value: string | null): string {
    return formatReportValue(c.type, value);
  }

  protected setParam(name: keyof ReportQuery, value: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [name]: value || null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected download(format: ReportExportFormat): void {
    const r = this.result();
    if (!r) return;
    const query: ReportQuery = {
      ...this.query(),
      from: r.from ?? undefined,
      to: r.to ?? undefined,
    };
    this.downloading.set(true);
    this.api.export(r.info.key, query, format).subscribe({
      next: (blob) => {
        this.downloading.set(false);
        const period = r.from && r.to ? `_${r.from}_${r.to}` : '';
        saveBlob(blob, `${r.info.key}${period}.${format}`);
      },
      error: () => this.downloading.set(false),
    });
  }
}
