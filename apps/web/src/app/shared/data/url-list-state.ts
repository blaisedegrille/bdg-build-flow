import { type Signal, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { type ListQuery, listQueryParams, readListQuery } from './list-query';

export interface UrlListState {
  query: Signal<ListQuery>;
  /** Changes the list state; any change other than the page returns to page 1. */
  update(patch: Partial<Omit<ListQuery, 'filters'>> & { filters?: Record<string, string> }): void;
}

/** Binds a list page to the URL query parameters. Call in an injection context. */
export function injectUrlListState(filterKeys: readonly string[] = []): UrlListState {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const query = toSignal(
    route.queryParamMap.pipe(map((params) => readListQuery(params, filterKeys))),
    {
      initialValue: readListQuery(route.snapshot.queryParamMap, filterKeys),
    },
  );
  return {
    query,
    update(patch) {
      const current = query();
      const next: ListQuery = {
        ...current,
        ...patch,
        filters: { ...current.filters, ...patch.filters },
        page: patch.page ?? (Object.keys(patch).some((k) => k !== 'page') ? 1 : current.page),
      };
      void router.navigate([], {
        relativeTo: route,
        queryParams: listQueryParams(next),
        queryParamsHandling: 'merge',
      });
    },
  };
}
