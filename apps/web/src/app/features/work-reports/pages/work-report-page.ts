import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { hasPermission, type WorkReport, type WorkReportStatus } from '@buildflow/contracts';
import type { Observable } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { WorkReportsApi } from '../data-access/work-reports.api';
import { ReasonDialog, type ReasonData } from '../../../shared/ui/reason-dialog';
import { WORK_REPORT_STATUS_COLORS, WORK_REPORT_STATUS_LABELS } from '../ui/work-report-labels';

/** One work report, with the actions its status allows: edit, submit, approve, reject, reopen. */
@Component({
  selector: 'bf-work-report-page',
  imports: [
    DatePipe,
    DecimalPipe,
    MoneyPipe,
    PageHeader,
    RouterLink,
    StatusChip,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a mat-button routerLink="/work-reports" class="back">
      <mat-icon svgIcon="arrow_back" />
      <ng-container i18n>Munkalapok</ng-container>
    </a>
    @if (report.isLoading() || busy()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    @if (report.value(); as r) {
      <bf-page-header
        [title]="(r.reportDate | date: 'yyyy. MM. dd.') ?? ''"
        [subtitle]="r.reportNo"
      >
        @if (r.editable && (r.status === 'draft' || r.status === 'rejected')) {
          @if (r.status === 'draft') {
            <button mat-button (click)="remove(r)" i18n>Törlés</button>
          }
          <a mat-stroked-button [routerLink]="['/work-reports', r.id, 'edit']">
            <mat-icon svgIcon="edit" />
            <ng-container i18n>Szerkesztés</ng-container>
          </a>
          <button mat-flat-button [disabled]="busy()" (click)="submit(r)">
            <mat-icon svgIcon="send" />
            <ng-container i18n>Beküldés</ng-container>
          </button>
        }
        @if (canApprove()) {
          @if (r.status === 'submitted') {
            <button mat-stroked-button [disabled]="busy()" (click)="reject(r)" i18n>
              Visszaküldés
            </button>
            <button mat-flat-button [disabled]="busy()" (click)="approve(r)">
              <mat-icon svgIcon="fact_check" />
              <ng-container i18n>Jóváhagyás</ng-container>
            </button>
          }
          @if (r.status === 'approved') {
            <button mat-stroked-button [disabled]="busy()" (click)="reopen(r)">
              <mat-icon svgIcon="undo" />
              <ng-container i18n>Jóváhagyás visszavonása</ng-container>
            </button>
          }
        }
      </bf-page-header>

      <div class="badges">
        <bf-status-chip [name]="statusName(r.status)" [color]="statusColor(r.status)" />
      </div>
      @if (r.status === 'rejected' && r.rejectionReason) {
        <p class="alert" role="alert">
          <ng-container i18n>Visszaküldés oka:</ng-container> {{ r.rejectionReason }}
        </p>
      }

      <div class="layout">
        <div>
          <section class="card">
            <h2 i18n>Munkaórák</h2>
            <div class="table-scroll">
              <table class="lines">
                <thead>
                  <tr>
                    <th i18n>Munkatárs</th>
                    <th i18n>Idő</th>
                    <th class="num" i18n>Óra</th>
                    @if (r.postedCost !== null) {
                      <th class="num" i18n>Óradíj</th>
                      <th class="num" i18n>Költség</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (e of r.entries; track e.id) {
                    <tr>
                      <td>
                        {{ e.employee.fullName }}
                        @if (e.description) {
                          <div class="secondary">{{ e.description }}</div>
                        }
                      </td>
                      <td class="nowrap">
                        @if (e.startTime) {
                          {{ e.startTime }}–{{ e.endTime }}
                          @if (e.breakMinutes) {
                            <div class="secondary" i18n>{{ e.breakMinutes }} perc szünet</div>
                          }
                        }
                      </td>
                      <td class="num">{{ e.hours | bfDecimal: 2 : true }}</td>
                      @if (r.postedCost !== null) {
                        <td class="num">{{ e.hourlyCost | bfMoney }}</td>
                        <td class="num">{{ e.laborCost | bfMoney }}</td>
                      }
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="2" i18n>Összesen</td>
                    <td class="num">{{ r.totalHours | bfDecimal: 2 : true }}</td>
                    @if (r.postedCost !== null) {
                      <td colspan="2"></td>
                    }
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          @if (r.equipment.length > 0) {
            <section class="card">
              <h2 i18n>Használt gépek</h2>
              <table class="lines">
                <tbody>
                  @for (q of r.equipment; track q.id) {
                    <tr>
                      <td>
                        {{ q.equipment.name }}
                        <div class="secondary">{{ q.equipment.internalCode }}</div>
                      </td>
                      <td class="num nowrap">
                        <ng-container i18n
                          >{{ q.usageHours | bfDecimal: 2 : true }} óra</ng-container
                        >
                      </td>
                      @if (r.postedCost !== null) {
                        <td class="num nowrap">
                          @if (q.cost) {
                            {{ q.cost | bfMoney }}
                          } @else if (r.status === 'approved') {
                            <span class="secondary" i18n>nincs belső díj</span>
                          }
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </section>
          }

          @if (r.materials.length > 0) {
            <section class="card">
              <h2 i18n>Felhasznált anyagok</h2>
              <table class="lines">
                <tbody>
                  @for (m of r.materials; track m.id) {
                    <tr>
                      <td>{{ m.description }}</td>
                      <td class="num nowrap">
                        {{ m.quantity | bfDecimal: 4 : true }} {{ m.unitCode }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </section>
          }
        </div>

        <aside>
          <section class="card">
            <h2 i18n>Adatok</h2>
            <dl class="facts">
              <dt i18n>Projekt</dt>
              <dd>
                @if (canSeeProjects()) {
                  <a [routerLink]="['/projects', r.project.id]">{{ r.project.projectNo }}</a>
                } @else {
                  {{ r.project.projectNo }}
                }
                <span class="secondary block">{{ r.project.name }}</span>
              </dd>
              @if (r.phase) {
                <dt i18n>Szakasz</dt>
                <dd>{{ r.phase.name }}</dd>
              }
              <dt i18n>Rögzítette</dt>
              <dd>{{ r.createdBy?.fullName ?? '–' }}</dd>
              @if (r.submittedAt) {
                <dt i18n>Beküldve</dt>
                <dd>{{ r.submittedAt | date: 'yyyy. MM. dd. HH:mm' }}</dd>
              }
              @if (r.reviewedAt) {
                <dt>{{ r.status === 'rejected' ? rejectedLabel : approvedLabel }}</dt>
                <dd>
                  {{ r.reviewedAt | date: 'yyyy. MM. dd. HH:mm' }}
                  <span class="secondary block">{{ r.reviewedBy?.fullName }}</span>
                </dd>
              }
              @if (r.postedCost !== null) {
                <dt i18n>Könyvelt költség</dt>
                <dd>
                  <strong>{{ r.postedCost | bfMoney }}</strong>
                </dd>
              }
            </dl>
            @if (r.description) {
              <h3 i18n>Elvégzett munka</h3>
              <p class="pre">{{ r.description }}</p>
            }
          </section>
        </aside>
      </div>
    }
  `,
  styleUrl: '../../../shared/ui/detail-page.scss',
  styles: `
    .badges {
      margin-bottom: 12px;
    }
    table.lines {
      width: 100%;
      border-collapse: collapse;
    }
    table.lines th,
    table.lines td {
      padding: 6px 8px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
      vertical-align: top;
    }
    table.lines th {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    table.lines tfoot td {
      font-weight: 600;
      border-bottom: none;
    }
    table.lines .num {
      text-align: right;
    }
    .nowrap {
      white-space: nowrap;
    }
    .secondary {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .block {
      display: block;
    }
    .pre {
      white-space: pre-wrap;
    }
    h3 {
      margin: 16px 0 4px;
      font: var(--mat-sys-title-small);
    }
  `,
})
export class WorkReportPage {
  private readonly api = inject(WorkReportsApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  protected readonly approvedLabel = $localize`Jóváhagyva`;
  protected readonly rejectedLabel = $localize`Visszaküldve`;

  protected readonly report = rxResource({ stream: () => this.api.get(this.id) });
  protected readonly busy = signal(false);
  private readonly actionError = signal<string | null>(null);
  protected readonly error = computed(() => {
    const e = this.report.error();
    return this.actionError() ?? (e ? generalErrorMessage(e) : null);
  });
  protected readonly canApprove = computed(() =>
    hasPermission(this.grants(), 'work-reports.approve'),
  );
  protected readonly canSeeProjects = computed(() => hasPermission(this.grants(), 'projects.read'));

  protected statusName(s: WorkReportStatus): string {
    return WORK_REPORT_STATUS_LABELS[s];
  }

  protected statusColor(s: WorkReportStatus): string {
    return WORK_REPORT_STATUS_COLORS[s];
  }

  protected submit(r: WorkReport): void {
    this.run(this.api.submit(r.id, r.version));
  }

  protected approve(r: WorkReport): void {
    confirmAction(this.dialog, {
      title: $localize`Munkalap jóváhagyása`,
      message: $localize`A munkaórák és a gépidő a munkatársak önköltségével a projekt költségei közé kerülnek.`,
      confirm: $localize`Jóváhagyás`,
    }).subscribe((ok) => {
      if (ok) this.run(this.api.approve(r.id, r.version));
    });
  }

  protected reject(r: WorkReport): void {
    this.askReason({
      title: $localize`Munkalap visszaküldése`,
      message: $localize`A rögzítő javíthatja és újra beküldheti.`,
      label: $localize`Mit kell javítani?`,
      confirm: $localize`Visszaküldés`,
    }).subscribe((reason) => {
      if (reason) this.run(this.api.reject(r.id, r.version, reason));
    });
  }

  protected reopen(r: WorkReport): void {
    this.askReason({
      title: $localize`Jóváhagyás visszavonása`,
      message: $localize`A könyvelt költségek sztornótételekkel visszavezetésre kerülnek, a munkalap ismét jóváhagyásra vár.`,
      label: $localize`A visszavonás oka`,
      confirm: $localize`Visszavonás`,
    }).subscribe((reason) => {
      if (reason) this.run(this.api.reopen(r.id, r.version, reason));
    });
  }

  protected remove(r: WorkReport): void {
    confirmAction(this.dialog, {
      title: $localize`Munkalap törlése`,
      message: $localize`A piszkozat véglegesen törlődik.`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.busy.set(true);
      this.api.remove(r.id).subscribe({
        next: () => void this.router.navigate(['/work-reports']),
        error: (e: unknown) => {
          this.busy.set(false);
          this.actionError.set(generalErrorMessage(e));
        },
      });
    });
  }

  private askReason(data: ReasonData): Observable<string | undefined> {
    return this.dialog
      .open<ReasonDialog, ReasonData, string>(ReasonDialog, {
        data,
        width: '480px',
        maxWidth: '95vw',
      })
      .afterClosed();
  }

  private run(request: Observable<WorkReport>): void {
    this.busy.set(true);
    this.actionError.set(null);
    request.subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.report.set(updated);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.actionError.set(generalErrorMessage(e));
      },
    });
  }
}
