import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, type MatDialogConfig } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import {
  type EquipmentDetail,
  type EquipmentStatus,
  type MaintenancePlan,
  type ManualEquipmentStatus,
  type ServiceRecord,
  type ServiceStatus,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import type { Observable } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { MoneyPipe } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusChip } from '../../../shared/ui/status-chip';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { EquipmentApi } from '../data-access/equipment.api';
import { AssignDialog, type AssignDialogData } from '../ui/assign-dialog';
import { EquipmentDialog } from '../ui/equipment-dialog';
import {
  CONDITION_LABELS,
  EQUIPMENT_STATUS_COLORS,
  EQUIPMENT_STATUS_LABELS,
  SERVICE_KIND_LABELS,
  SERVICE_STATUS_COLORS,
  SERVICE_STATUS_LABELS,
} from '../ui/equipment-labels';
import { PlanDialog, type PlanDialogData } from '../ui/plan-dialog';
import { ReturnDialog } from '../ui/return-dialog';
import { ServiceRecordDialog, type ServiceRecordDialogData } from '../ui/service-record-dialog';
import { EquipmentStatusDialog, type StatusDialogData } from '../ui/status-dialog';

const WIDE: MatDialogConfig = { width: '640px', maxWidth: '96vw', autoFocus: false };

/** One item: data, whereabouts, assignment history, maintenance plans and service work. */
@Component({
  selector: 'bf-equipment-page',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    PageHeader,
    StatusChip,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './equipment-page.html',
  styleUrls: ['../../../shared/ui/detail-page.scss', './equipment-page.scss'],
})
export class EquipmentPage {
  readonly id = input.required<string>();
  private readonly api = inject(EquipmentApi);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly grants = inject(Store).selectSignal(selectPermissions);

  protected readonly conditionLabels = CONDITION_LABELS;
  protected readonly kindLabels = SERVICE_KIND_LABELS;
  protected readonly telephely = $localize`Telephelyen`;

  protected readonly canManage = computed(() => hasPermission(this.grants(), 'equipment.manage'));
  protected readonly canSeeProjects = computed(() => hasPermission(this.grants(), 'projects.read'));

  protected readonly equipment = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.get(params),
  });
  protected readonly loadError = computed(() => {
    const e = this.equipment.error();
    return e ? generalErrorMessage(e) : null;
  });
  protected readonly openRecords = computed(() =>
    (this.equipment.value()?.serviceRecords ?? []).filter(
      (r) => r.status === 'open' || r.status === 'in_progress',
    ),
  );
  protected readonly pastRecords = computed(() =>
    (this.equipment.value()?.serviceRecords ?? []).filter(
      (r) => r.status === 'done' || r.status === 'cancelled',
    ),
  );

  protected statusName(s: EquipmentStatus): string {
    return EQUIPMENT_STATUS_LABELS[s];
  }

  protected statusColor(s: EquipmentStatus): string {
    return EQUIPMENT_STATUS_COLORS[s];
  }

  protected serviceStatusName(s: ServiceStatus): string {
    return SERVICE_STATUS_LABELS[s];
  }

  protected serviceStatusColor(s: ServiceStatus): string {
    return SERVICE_STATUS_COLORS[s];
  }

  protected edit(e: EquipmentDetail): void {
    this.afterSave(
      this.dialog
        .open<EquipmentDialog, EquipmentDetail, EquipmentDetail>(EquipmentDialog, {
          data: e,
          width: '720px',
          maxWidth: '96vw',
        })
        .afterClosed(),
    );
  }

  protected assign(e: EquipmentDetail, mode: 'assign' | 'transfer'): void {
    this.afterSave(
      this.dialog
        .open<AssignDialog, AssignDialogData, EquipmentDetail>(AssignDialog, {
          ...WIDE,
          data: { equipment: e, mode },
        })
        .afterClosed(),
      mode === 'assign' ? $localize`Kiadva.` : $localize`Átadva.`,
    );
  }

  protected returnItem(e: EquipmentDetail): void {
    this.afterSave(
      this.dialog
        .open<ReturnDialog, EquipmentDetail, EquipmentDetail>(ReturnDialog, {
          ...WIDE,
          data: e,
        })
        .afterClosed(),
      $localize`Visszavéve.`,
    );
  }

  protected setStatus(e: EquipmentDetail, status: ManualEquipmentStatus): void {
    this.afterSave(
      this.dialog
        .open<EquipmentStatusDialog, StatusDialogData, EquipmentDetail>(EquipmentStatusDialog, {
          width: '480px',
          maxWidth: '96vw',
          data: { equipment: e, status },
        })
        .afterClosed(),
    );
  }

  protected recordService(e: EquipmentDetail, extra: Partial<ServiceRecordDialogData> = {}): void {
    this.afterSave(
      this.dialog
        .open<ServiceRecordDialog, ServiceRecordDialogData, ServiceRecord>(ServiceRecordDialog, {
          ...WIDE,
          data: { equipment: e, ...extra },
        })
        .afterClosed(),
    );
  }

  protected start(e: EquipmentDetail, r: ServiceRecord): void {
    this.afterSave(
      this.api.updateRecord(e.id, r.id, { status: 'in_progress', version: r.version }),
    );
  }

  protected cancelRecord(e: EquipmentDetail, r: ServiceRecord): void {
    confirmAction(this.dialog, {
      title: $localize`Szervizesemény elvetése`,
      message: $localize`Az esemény elvetett állapotba kerül, és nem szerkeszthető tovább.`,
      confirm: $localize`Elvetés`,
    }).subscribe((ok) => {
      if (ok) {
        this.afterSave(
          this.api.updateRecord(e.id, r.id, { status: 'cancelled', version: r.version }),
        );
      }
    });
  }

  protected editPlan(e: EquipmentDetail, plan: MaintenancePlan | null): void {
    this.afterSave(
      this.dialog
        .open<PlanDialog, PlanDialogData, MaintenancePlan[] | true>(PlanDialog, {
          ...WIDE,
          data: { equipmentId: e.id, plan },
        })
        .afterClosed(),
    );
  }

  protected remove(e: EquipmentDetail): void {
    confirmAction(this.dialog, {
      title: $localize`Eszköz törlése`,
      message: $localize`${e.internalCode} ${e.name} véglegesen törlődik. Előzményekkel rendelkező eszköz csak selejtezhető.`,
      confirm: $localize`Törlés`,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.remove(e.id).subscribe({
        next: () => void this.router.navigate(['/equipment']),
        error: (err: unknown) => this.fail(err),
      });
    });
  }

  /** Reloads after a dialog or request that changed the item. */
  private afterSave(result: Observable<unknown>, message?: string): void {
    result.subscribe({
      next: (changed) => {
        if (!changed) return;
        if (message) this.snackBar.open(message, undefined, { duration: 3000 });
        this.equipment.reload();
      },
      error: (err: unknown) => this.fail(err),
    });
  }

  private fail(err: unknown): void {
    this.snackBar.open(generalErrorMessage(err), undefined, { duration: 5000 });
    this.equipment.reload();
  }
}
