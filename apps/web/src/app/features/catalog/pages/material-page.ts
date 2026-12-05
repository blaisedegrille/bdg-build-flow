import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import {
  type Material,
  type MaterialPrice,
  type SupplierMaterial,
  hasPermission,
} from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { generalErrorMessage } from '../../../core/api/problem';
import { DecimalPipe, MoneyPipe } from '../../../shared/format/decimal';
import { confirmAction } from '../../../shared/ui/confirm-dialog';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { CatalogApi } from '../data-access/catalog.api';
import { PRICE_SOURCE_LABELS, PRICE_TYPE_LABELS } from '../ui/catalog-labels';
import { MaterialDialog } from '../ui/material-dialog';
import { PriceDialog, type PriceDialogData } from '../ui/price-dialog';
import { SupplierLinkDialog, type SupplierLinkData } from '../ui/supplier-link-dialog';

@Component({
  selector: 'bf-material-page',
  imports: [
    DatePipe,
    DecimalPipe,
    MoneyPipe,
    RouterLink,
    PageHeader,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTableModule,
    MatTooltipModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './material-page.html',
  styleUrls: ['../../../shared/ui/detail-page.scss', '../../../shared/ui/list-page.scss'],
})
export class MaterialPage {
  readonly id = input.required<string>();
  private readonly api = inject(CatalogApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'inventory.manage'));
  protected readonly canSeeSuppliers = computed(() =>
    hasPermission(this.grants(), 'suppliers.read'),
  );

  protected readonly material = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.material(params),
  });
  protected readonly prices = rxResource({
    params: () => ({ id: this.id(), version: this.material.value()?.version }),
    stream: ({ params }) => this.api.materialPrices(params.id),
  });
  protected readonly loadError = computed(() => {
    const error = this.material.error();
    return error ? generalErrorMessage(error) : null;
  });
  protected readonly supplierColumns = computed(() =>
    this.canManage()
      ? ['supplier', 'sku', 'pack', 'lastPrice', 'actions']
      : ['supplier', 'sku', 'pack', 'lastPrice'],
  );
  protected readonly priceColumns = ['validFrom', 'type', 'supplier', 'price', 'source'];

  protected priceTypeName(p: MaterialPrice): string {
    return PRICE_TYPE_LABELS[p.priceType];
  }

  protected sourceName(p: MaterialPrice): string {
    return PRICE_SOURCE_LABELS[p.source];
  }

  protected edit(m: Material): void {
    this.dialog
      .open<MaterialDialog, Material, Material>(MaterialDialog, {
        data: m,
        width: '640px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => this.saved(saved));
  }

  protected recordPrice(m: Material, link?: SupplierMaterial): void {
    this.dialog
      .open<PriceDialog, PriceDialogData, Material>(PriceDialog, {
        data: { material: m, ...(link ? { supplier: link.supplier } : {}) },
        width: '560px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => this.saved(saved));
  }

  protected editLink(m: Material, link: SupplierMaterial | null): void {
    this.dialog
      .open<SupplierLinkDialog, SupplierLinkData, Material>(SupplierLinkDialog, {
        data: { material: m, link },
        width: '560px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((saved) => this.saved(saved));
  }

  protected removeLink(m: Material, link: SupplierMaterial): void {
    confirmAction(this.dialog, {
      title: $localize`Szállító eltávolítása`,
      message: $localize`${link.supplier.name}:supplier: nem lesz ennek az anyagnak a szállítója. A korábbi árai az ártörténetben maradnak.`,
      confirm: $localize`Eltávolítás`,
      danger: true,
    }).subscribe((ok) => {
      if (!ok) return;
      this.api.removeSupplierLink(m.id, link.supplier.id).subscribe({
        next: (saved) => this.saved(saved),
        error: (error: unknown) =>
          this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 }),
      });
    });
  }

  private saved(material: Material | undefined): void {
    if (!material) return;
    this.material.set(material);
    this.snackBar.open($localize`Mentve.`, undefined, { duration: 3000 });
  }
}
