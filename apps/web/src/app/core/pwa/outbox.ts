import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { apiUrl } from '../api/api-url';
import { generalErrorMessage } from '../api/problem';
import { selectUser } from '../../store/auth/auth.feature';
import { Connectivity } from './connectivity';
import { type OutboxStore, openOutboxStore } from './outbox-store';

const RETRY_MS = 5 * 60_000;

/** Only drafts may be written offline (docs/architecture.md, risk 7). */
export type OutboxKind = 'work-report' | 'note';

export interface OutboxItem {
  /** Sent with the item; the server stores a repeated send once. */
  clientRef: string;
  /** Items belong to the user who wrote them; another user on the device never sees them. */
  userId: string;
  kind: OutboxKind;
  /** What the user sees in the list. */
  label: string;
  /** API path to POST to, e.g. `work-reports` or `projects/<id>/notes`. */
  path: string;
  body: Record<string, unknown>;
  /** Extra data to reopen a draft (e.g. the project's number and name). */
  meta?: Record<string, unknown>;
  createdAt: string;
  /** Why the server refused it last time; it stays until fixed or deleted. */
  lastError: string | null;
}

export type NewOutboxItem = Omit<OutboxItem, 'userId' | 'createdAt' | 'lastError'>;

/** Offline drafts waiting to be sent, and the sending. */
@Injectable({ providedIn: 'root' })
export class Outbox {
  private readonly http = inject(HttpClient);
  private readonly connectivity = inject(Connectivity);
  private readonly user = inject(Store).selectSignal(selectUser);
  private readonly store: OutboxStore<OutboxItem> = openOutboxStore<OutboxItem>();
  private readonly all = signal<OutboxItem[]>([]);

  /** The signed-in user's items, oldest first. */
  readonly items = computed(() => {
    const id = this.user()?.id;
    return this.all()
      .filter((i) => i.userId === id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  });
  readonly syncing = signal(false);

  private readonly loaded = this.refresh();

  constructor() {
    // Coming back online or signing in sends what is waiting. Only those changes trigger
    // it (not the items themselves), so a failed send cannot loop.
    effect(() => {
      const online = this.connectivity.online();
      const userId = this.user()?.id;
      if (online && userId) void this.loaded.then(() => this.sync());
    });
    // The browser's online flag can be wrong: retry now and then while items wait.
    setInterval(() => {
      if (this.connectivity.online() && this.items().some((i) => !i.lastError)) void this.sync();
    }, RETRY_MS);
  }

  async add(item: NewOutboxItem): Promise<void> {
    const userId = this.user()?.id;
    if (!userId) throw new Error('Not signed in.');
    await this.store.put({ ...item, userId, createdAt: new Date().toISOString(), lastError: null });
    await this.refresh();
  }

  async remove(clientRef: string): Promise<void> {
    await this.store.delete(clientRef);
    await this.refresh();
  }

  get(clientRef: string): OutboxItem | undefined {
    return this.items().find((i) => i.clientRef === clientRef);
  }

  /**
   * Sends every item of the user, oldest first. Stops at the first network failure (still
   * offline); a refusal (validation, permission) is kept on the item for the user to see.
   * Refused items are retried only when asked (`retryRefused`, the "send now" button).
   * Returns how many were sent.
   */
  async sync(retryRefused = false): Promise<number> {
    if (this.syncing()) return 0;
    this.syncing.set(true);
    let sent = 0;
    try {
      for (const item of this.items().filter((i) => !i.lastError || retryRefused)) {
        try {
          await firstValueFrom(
            this.http.post(apiUrl(item.path), { ...item.body, clientRef: item.clientRef }),
          );
          await this.store.delete(item.clientRef);
          sent++;
        } catch (e: unknown) {
          if (e instanceof HttpErrorResponse && (e.status === 0 || e.status === 401)) break;
          await this.store.put({ ...item, lastError: generalErrorMessage(e) });
        }
      }
    } finally {
      await this.refresh();
      this.syncing.set(false);
    }
    return sent;
  }

  private async refresh(): Promise<void> {
    this.all.set(await this.store.all());
  }
}

/** A request that never reached the server (offline, DNS, the server down). */
export function isNetworkError(e: unknown): boolean {
  return e instanceof HttpErrorResponse && e.status === 0;
}
