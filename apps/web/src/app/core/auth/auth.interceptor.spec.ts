import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { AuthSession } from '@buildflow/contracts';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { AuthActions } from '../../store/auth/auth.actions';
import { authInterceptor } from './auth.interceptor';
import { TokenStore } from './token-store';

const session = (token: string) =>
  ({
    accessToken: token,
    expiresIn: 900,
    user: {
      id: 'u1',
      email: 'a@b.hu',
      fullName: 'A B',
      employeeId: null,
      roles: [],
      permissions: {},
    },
  }) satisfies AuthSession;

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let tokens: TokenStore;
  let store: MockStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideMockStore(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    tokens = TestBed.inject(TokenStore);
    store = TestBed.inject(MockStore);
    vi.spyOn(store, 'dispatch');
    tokens.accept(session('t1'));
  });

  afterEach(() => {
    backend.verify();
    tokens.clear();
  });

  it('sends the access token to the API only', () => {
    http.get('/api/v1/users').subscribe();
    http.get('https://example.com/data').subscribe();
    expect(backend.expectOne('/api/v1/users').request.headers.get('Authorization')).toBe(
      'Bearer t1',
    );
    expect(backend.expectOne('https://example.com/data').request.headers.has('Authorization')).toBe(
      false,
    );
  });

  it('does not send the token to login or refresh', () => {
    http.post('/api/v1/auth/login', {}).subscribe();
    expect(backend.expectOne('/api/v1/auth/login').request.headers.has('Authorization')).toBe(
      false,
    );
  });

  it('renews the token once on 401 and retries', () => {
    let body: unknown;
    http.get('/api/v1/users').subscribe((b) => (body = b));
    backend.expectOne('/api/v1/users').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/v1/auth/refresh').flush({ data: session('t2') });
    const retry = backend.expectOne('/api/v1/users');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer t2');
    retry.flush({ ok: true });
    expect(body).toEqual({ ok: true });
  });

  it('ends the session when renewal fails', () => {
    let status = 0;
    http.get('/api/v1/users').subscribe({ error: (e: { status: number }) => (status = e.status) });
    backend.expectOne('/api/v1/users').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend
      .expectOne('/api/v1/auth/refresh')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(status).toBe(401);
    expect(store.dispatch).toHaveBeenCalledWith(AuthActions.sessionExpired());
  });

  it('passes other errors through untouched', () => {
    let status = 0;
    http.get('/api/v1/users').subscribe({ error: (e: { status: number }) => (status = e.status) });
    backend.expectOne('/api/v1/users').flush(null, { status: 403, statusText: 'Forbidden' });
    expect(status).toBe(403);
  });
});
