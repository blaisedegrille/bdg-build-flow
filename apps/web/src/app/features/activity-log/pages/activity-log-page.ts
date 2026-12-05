import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import type { ActivityLogEntry } from '@buildflow/contracts';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { PageHeader } from '../../../shared/ui/page-header';
import { ActivityLogApi } from '../data-access/activity-log.api';
import { ENTITY_TYPE_LABELS, FIELD_LABELS, formatValue } from '../activity-labels';

@Component({
  selector: 'bf-activity-log-page',
  imports: [
    DatePipe,
    PageHeader,
    MatFormFieldModule,
    MatSelectModule,
    MatPaginatorModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './activity-log-page.html',
  styleUrls: ['../../../shared/ui/list-page.scss', './activity-log-page.scss'],
})
export class ActivityLogPage {
  private readonly api = inject(ActivityLogApi);
  protected readonly list = injectUrlListState(['entityType']);
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly entityTypes = Object.entries(ENTITY_TYPE_LABELS);
  protected readonly formatValue = formatValue;
  protected readonly systemLabel = $localize`Rendszer`;

  protected readonly entries = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  protected readonly rows = computed(() => this.entries.value()?.data ?? []);
  protected readonly total = computed(() => this.entries.value()?.meta.total ?? 0);
  protected readonly error = computed(() => {
    const error = this.entries.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected changes(entry: ActivityLogEntry): { field: string; from: unknown; to: unknown }[] {
    return Object.entries(entry.changes ?? {}).map(([field, c]) => ({
      field: FIELD_LABELS[field] ?? field,
      ...c,
    }));
  }

  protected onEntityType(value: string | null): void {
    this.list.update({ filters: { entityType: value ?? '' } });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }
}
