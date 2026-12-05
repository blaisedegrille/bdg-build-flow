import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Employee, ListResponse, PersonRef } from '@buildflow/contracts';
import { type Observable, map, shareReplay } from 'rxjs';
import { apiUrl } from '../../core/api/api-url';

/**
 * Active employees for pickers (manager, members, assignees). Needs `employees.read`;
 * without it the pickers show only people already assigned.
 */
@Injectable({ providedIn: 'root' })
export class EmployeeOptions {
  private readonly http = inject(HttpClient);
  private cached: Observable<PersonRef[]> | null = null;

  active(): Observable<PersonRef[]> {
    this.cached ??= this.http
      .get<ListResponse<Employee>>(apiUrl('employees'), {
        params: { active: 'true', pageSize: 100, sort: 'fullName' },
      })
      .pipe(
        map((r) => r.data.map((e) => ({ id: e.id, fullName: e.fullName }))),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    return this.cached;
  }

  /** Forget the cache, e.g. after an employee was added. */
  reset(): void {
    this.cached = null;
  }
}
