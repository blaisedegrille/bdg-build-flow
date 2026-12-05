import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { selectUser } from '../../store/auth/auth.feature';
import { Connectivity } from './connectivity';
import { Outbox, isNetworkError } from './outbox';

describe('Outbox', () => {
  let outbox: Outbox;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ selectors: [{ selector: selectUser, value: { id: 'u1' } }] }),
        // Offline at first: nothing is sent until asked.
        { provide: Connectivity, useValue: { online: () => false } },
      ],
    });
    outbox = TestBed.inject(Outbox);
    http = TestBed.inject(HttpTestingController);
  });

  const draft = (clientRef: string) => ({
    clientRef,
    kind: 'note' as const,
    label: 'Jegyzet',
    path: 'projects/p1/notes',
    body: { body: 'Szia' },
  });

  it('sends items with their client id and forgets the sent ones', async () => {
    await outbox.add(draft('a'));
    expect(outbox.items().map((i) => i.clientRef)).toEqual(['a']);

    const done = outbox.sync();
    await Promise.resolve();
    const req = http.expectOne('/api/v1/projects/p1/notes');
    expect(req.request.body).toEqual({ body: 'Szia', clientRef: 'a' });
    req.flush({ data: {} });
    expect(await done).toBe(1);
    expect(outbox.items()).toEqual([]);
  });

  it('keeps refused items with the reason, and stops when the network is gone', async () => {
    await outbox.add(draft('a'));
    await outbox.add(draft('b'));
    const done = outbox.sync();
    await Promise.resolve();
    http
      .expectOne('/api/v1/projects/p1/notes')
      .flush({ title: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
    await new Promise((r) => setTimeout(r));
    http.expectOne('/api/v1/projects/p1/notes').error(new ProgressEvent('error'), { status: 0 });
    expect(await done).toBe(0);
    const [a, b] = outbox.items();
    expect(a?.lastError).toBeTruthy();
    expect(b?.lastError).toBeNull();
  });

  it('recognises network failures', () => {
    expect(isNetworkError(new HttpErrorResponse({ status: 0 }))).toBe(true);
    expect(isNetworkError(new HttpErrorResponse({ status: 400 }))).toBe(false);
  });
});
