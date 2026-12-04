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

/**
 * Hungarian paginator labels. Provide it on each lazy route with a paginated list, not in
 * `app.config.ts`: imported there, it pulls the paginator with select, form field, forms and
 * overlay (about 185 kB) into the first download.
 */
export function providePaginatorIntl(): Provider[] {
  return [{ provide: MatPaginatorIntl, useClass: HungarianPaginatorIntl }];
}
