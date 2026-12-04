import { Injectable, type Provider } from '@angular/core';
import { MatPaginatorIntl } from '@angular/material/paginator';

@Injectable()
export class HungarianPaginatorIntl extends MatPaginatorIntl {
  override itemsPerPageLabel = $localize`Sorok oldalanként:`;
  override nextPageLabel = $localize`Következő oldal`;
  override previousPageLabel = $localize`Előző oldal`;
  override firstPageLabel = $localize`Első oldal`;
  override lastPageLabel = $localize`Utolsó oldal`;

  override getRangeLabel = (page: number, pageSize: number, length: number): string => {
    if (length === 0 || pageSize === 0) return $localize`0 / ${length}:total:`;
    const start = page * pageSize + 1;
    const end = Math.min(start + pageSize - 1, length);
    return $localize`${start}:start:–${end}:end: / ${length}:total:`;
  };
}

/** Hungarian texts for Material components that have built-in labels. */
export function provideMaterialIntl(): Provider[] {
  return [{ provide: MatPaginatorIntl, useClass: HungarianPaginatorIntl }];
}
