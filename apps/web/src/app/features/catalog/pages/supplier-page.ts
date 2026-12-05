import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { type Supplier, hasPermission } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { MoneyPipe } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { CatalogApi } from '../data-access/catalog.api';
import { SUPPLIER_KIND_LABELS } from '../ui/catalog-labels';
import { SupplierDialog } from '../ui/supplier-dialog';

@Component({
  selector: 'bf-supplier-page',
  imports: [
    RouterLink,
    MoneyPipe,
    PageHeader,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTableModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a mat-button routerLink="/suppliers" class="back">
      <mat-icon svgIcon="arrow_back" />
      <ng-container i18n>Szállítók</ng-container>
    </a>
    @if (supplier.isLoading() && !supplier.value()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (supplier.error()) {
      <p class="alert" role="alert">{{ loadError() }}</p>
    }
    @if (supplier.value(); as s) {
      <bf-page-header [title]="s.name" [subtitle]="kindLabels[s.kind]">
        @if (canManage()) {
          <button mat-stroked-button (click)="remove(s)" i18n>Törlés</button>
          <button mat-flat-button (click)="edit(s)">
            <mat-icon svgIcon="edit" />
            <ng-container i18n>Szerkesztés</ng-container>
          </button>
        }
      </bf-page-header>
      <div class="layout">
        <section class="card">
          <h2 i18n>Szállított anyagok</h2>
          @if (canSeeMaterials()) {
            <div class="table-scroll">
              <table mat-table [dataSource]="materials.value() ?? []">
                <ng-container matColumnDef="name">
                  <th mat-header-cell *matHeaderCellDef i18n>Anyag</th>
                  <td mat-cell *matCellDef="let m">
                    <strong>{{ m.name }}</strong>
                    <div class="secondary">{{ m.sku }}</div>
                  </td>
                </ng-container>
                <ng-container matColumnDef="lastPrice">
                  <th mat-header-cell *matHeaderCellDef class="num" i18n>Utolsó ár</th>
                  <td mat-cell *matCellDef="let m" class="num">
                    @if (m.lastPrice) {
                      {{ m.lastPrice | bfMoney: m.currency }} / {{ m.unitCode }}
                    } @else {
                      <span class="secondary">–</span>
                    }
                  </td>
                </ng-container>
                <tr mat-header-row *matHeaderRowDef="columns"></tr>
                <tr
                  mat-row
                  *matRowDef="let row; columns: columns"
                  class="clickable"
                  tabindex="0"
                  (click)="openMaterial(row.id)"
                  (keydown.enter)="openMaterial(row.id)"
                ></tr>
                <tr class="mat-row" *matNoDataRow>
                  <td class="empty" [attr.colspan]="columns.length" i18n>
                    Még nincs hozzárendelt anyag. Anyagot az anyag adatlapján lehet szállítóhoz
                    kötni.
                  </td>
                </tr>
              </table>
            </div>
          } @else {
            <p class="secondary" i18n>Az anyagok megtekintéséhez nincs jogosultságod.</p>
          }
        </section>
        <aside>
          <section class="card">
            <h2 i18n>Adatok</h2>
            <dl class="facts">
              @if (!s.isActive) {
                <dt i18n>Állapot</dt>
                <dd i18n>Inaktív</dd>
              }
              <dt i18n>Adószám</dt>
              <dd>{{ s.taxNumber || '–' }}</dd>
              <dt i18n>Kapcsolattartó</dt>
              <dd>{{ s.contactName || '–' }}</dd>
              <dt i18n>Telefon</dt>
              <dd>
                @if (s.phone) {
                  <a [href]="'tel:' + s.phone">{{ s.phone }}</a>
                } @else {
                  –
                }
              </dd>
              <dt i18n>E-mail</dt>
              <dd>
                @if (s.email) {
                  <a [href]="'mailto:' + s.email">{{ s.email }}</a>
                } @else {
                  –
                }
              </dd>
              @if (s.website) {
                <dt i18n>Weboldal</dt>
                <dd>{{ s.website }}</dd>
              }
              <dt i18n>Cím</dt>
              <dd>{{ address(s) || '–' }}</dd>
              @if (s.notes) {
                <dt i18n>Megjegyzés</dt>
                <dd class="pre">{{ s.notes }}</dd>
              }
            </dl>
          </section>
        </aside>
      </div>
    }
  `,
  styleUrls: ['../../../shared/ui/detail-page.scss', '../../../shared/ui/list-page.scss'],
})
export class SupplierPage {
  readonly id = input.required<string>();
  private readonly api = inject(CatalogApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'suppliers.manage'));
  protected readonly canSeeMaterials = computed(() =>
    hasPermission(this.grants(), 'inventory.read'),
  );
  protected readonly kindLabels = SUPPLIER_KIND_LABELS;
  protected readonly columns = ['name', 'lastPrice'];

  protected readonly supplier = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.supplier(params),
  });
  protected readonly materials = rxResource({
    params: () => (this.canSeeMaterials() ? this.id() : null),
    stream: ({ params }) => (params ? this.api.supplierMaterials(params) : of([])),
  });
  protected readonly loadError = computed(() => {
    const error = this.supplier.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected address(s: Supplier): string {
    const a = s.address;
    return [a.postalCode, a.city].filter(Boolean).join(' ') + (a.street ? `, ${a.street}` : '');
  }

  protected openMaterial(id: string): void {
    void this.router.navigate(['/materials', id]);
  }

  protected edit(s: Supplier): void {
    this.dialog
      .open<SupplierDialog, Supplier, Supplier>(SupplierDialog, {
        data: s,
        width: '640px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (!saved) return;
        this.supplier.set(saved);
        this.snackBar.open($localize`Mentve.`, undefined, { duration: 3000 });
      });
  }

  protected remove(s: Supplier): void {
    confirmAction(this.dialog, {
      title: $localize`Szállító törlése`,
      message: $localize`Biztosan törlöd: ${s.name}:name:? Ha anyag vagy ár kapcsolódik hozzá, csak inaktiválni lehet.`,
      confirm: $localize`Törlés`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.removeSupplier(s.id).subscribe({
        next: () => {
          this.snackBar.open($localize`Szállító törölve.`, undefined, { duration: 3000 });
          void this.router.navigate(['/suppliers']);
        },
        error: (error: unknown) =>
          this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 }),
      });
    });
  }
}
