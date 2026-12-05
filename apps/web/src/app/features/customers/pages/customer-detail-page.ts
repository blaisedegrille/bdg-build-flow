import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import {
  type Customer,
  type Project,
  type ProjectSummary,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { CUSTOMER_TYPE_LABELS } from '../../../shared/ui/labels';
import { NotesPanel } from '../../../shared/ui/notes-panel';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { ProjectsApi } from '../../projects/data-access/projects.api';
import { ProjectDialog, type ProjectDialogData } from '../../projects/ui/project-dialog';
import { ProjectTable } from '../../projects/ui/project-table';
import { QuotationsApi } from '../../quotations/data-access/quotations.api';
import { QuotationTable } from '../../quotations/ui/quotation-table';
import { CustomersApi } from '../data-access/customers.api';
import { CustomerDialog } from '../ui/customer-dialog';

@Component({
  selector: 'bf-customer-detail-page',
  imports: [
    RouterLink,
    PageHeader,
    HasPermissionDirective,
    NotesPanel,
    ProjectTable,
    QuotationTable,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-detail-page.html',
  styleUrl: '../../../shared/ui/detail-page.scss',
})
export class CustomerDetailPage {
  /** Route parameter. */
  readonly id = input.required<string>();
  private readonly api = inject(CustomersApi);
  private readonly projectsApi = inject(ProjectsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canSeeProjects = computed(() => hasPermission(this.grants(), 'projects.read'));
  protected readonly canSeeQuotations = computed(() =>
    hasPermission(this.grants(), 'quotations.read'),
  );
  private readonly quotationsApi = inject(QuotationsApi);
  protected readonly quotations = rxResource({
    params: () => (this.canSeeQuotations() ? this.id() : null),
    stream: ({ params }) =>
      params
        ? this.quotationsApi.list({
            page: 1,
            pageSize: 50,
            sort: '-updatedAt',
            filters: { customerId: params },
          })
        : of(null),
  });
  protected readonly canModerateNotes = computed(() =>
    hasPermission(this.grants(), 'customers.update', 'all'),
  );
  protected readonly typeLabels = CUSTOMER_TYPE_LABELS;

  protected readonly customer = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.get(params),
  });
  protected readonly projects = rxResource({
    params: () => (this.canSeeProjects() ? this.id() : null),
    stream: ({ params }) =>
      params
        ? this.projectsApi.list({
            page: 1,
            pageSize: 100,
            sort: '-updatedAt',
            filters: { customerId: params },
          })
        : of(null),
  });
  protected readonly subtitle = computed(() => {
    const c = this.customer.value();
    if (!c) return '';
    return c.isActive
      ? this.typeLabels[c.type]
      : $localize`${this.typeLabels[c.type]}:type: · inaktív`;
  });
  protected readonly projectRows = computed(() => this.projects.value()?.data ?? []);
  protected readonly address = computed(() => {
    const a = this.customer.value()?.billingAddress;
    if (!a) return null;
    const line = [a.postalCode, a.city].filter(Boolean).join(' ');
    const full = [line, a.street].filter(Boolean).join(', ');
    return full || null;
  });

  protected edit(customer: Customer): void {
    this.dialog
      .open<CustomerDialog, Customer, Customer>(CustomerDialog, {
        data: customer,
        width: '720px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) this.customer.set(saved);
      });
  }

  protected remove(customer: Customer): void {
    confirmAction(this.dialog, {
      title: $localize`Ügyfél törlése`,
      message: $localize`Biztosan törlöd: ${customer.name}:name:? Projekttel rendelkező ügyfél nem törölhető, csak inaktiválható.`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.remove(customer.id).subscribe({
        next: () => {
          this.snackBar.open($localize`Ügyfél törölve.`, undefined, { duration: 3000 });
          void this.router.navigate(['/customers']);
        },
        error: (error: unknown) =>
          this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 }),
      });
    });
  }

  protected newProject(customer: Customer): void {
    this.dialog
      .open<ProjectDialog, ProjectDialogData, Project>(ProjectDialog, {
        data: { project: null, customer: { id: customer.id, name: customer.name } },
        width: '720px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) void this.router.navigate(['/projects', saved.id]);
      });
  }

  protected openQuotation(id: string): void {
    void this.router.navigate(['/quotations', id]);
  }

  protected openProject(project: ProjectSummary): void {
    void this.router.navigate(['/projects', project.id]);
  }
}
