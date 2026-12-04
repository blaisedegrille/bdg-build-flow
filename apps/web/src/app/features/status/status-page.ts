import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import type { HealthStatus } from '@buildflow/contracts';
import { HealthApi } from '../../core/api/health-api';

type ViewState =
  { kind: 'loading' } | { kind: 'loaded'; health: HealthStatus } | { kind: 'unreachable' };

/**
 * Phase 0 placeholder: proves the web app, dev proxy, API and database are wired
 * together. Replaced by the login screen and app shell in Phase 1.
 */
@Component({
  selector: 'bf-status-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="status">
      <h1>BuildFlow</h1>
      @switch (state().kind) {
        @case ('loading') {
          <p role="status">Checking the API…</p>
        }
        @case ('unreachable') {
          <p role="alert" class="bad">The API cannot be reached.</p>
        }
        @case ('loaded') {
          @if (health(); as h) {
            <dl>
              <dt>API</dt>
              <dd [class.ok]="h.status === 'ok'" [class.bad]="h.status !== 'ok'">{{ h.status }}</dd>
              <dt>Database</dt>
              <dd [class.ok]="h.checks.database === 'up'" [class.bad]="h.checks.database !== 'up'">
                {{ h.checks.database }}
              </dd>
              <dt>Version</dt>
              <dd>{{ h.version }}</dd>
            </dl>
          }
        }
      }
    </main>
  `,
  styles: `
    .status {
      max-width: 28rem;
      margin: 4rem auto;
      padding: 0 1rem;
      font-family: system-ui, sans-serif;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.5rem 1.5rem;
    }
    dt {
      font-weight: 600;
    }
    dd {
      margin: 0;
    }
    .ok {
      color: #1b7f3b;
    }
    .bad {
      color: #b3261e;
    }
  `,
})
export class StatusPage {
  private readonly api = inject(HealthApi);

  protected readonly state = signal<ViewState>({ kind: 'loading' });

  protected health(): HealthStatus | null {
    const s = this.state();
    return s.kind === 'loaded' ? s.health : null;
  }

  constructor() {
    this.api.check().subscribe({
      next: (health) => this.state.set({ kind: 'loaded', health }),
      error: (err: unknown) => {
        // A 503 still carries a HealthStatus body describing what is down.
        if (err instanceof HttpErrorResponse && err.status === 503 && isHealthStatus(err.error)) {
          this.state.set({ kind: 'loaded', health: err.error });
        } else {
          this.state.set({ kind: 'unreachable' });
        }
      },
    });
  }
}

function isHealthStatus(value: unknown): value is HealthStatus {
  return typeof value === 'object' && value !== null && 'status' in value && 'checks' in value;
}
