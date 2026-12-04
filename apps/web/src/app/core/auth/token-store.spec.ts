import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { AuthSession, CurrentUser } from '@buildflow/contracts';
import { TokenStore } from './token-store';

const user: CurrentUser = {
  id: 'u1',
  email: 'anna@pelda.hu',
  fullName: 'Kovács Anna',
  employeeId: null,
  roles: ['owner'],
  permissions: { 'users.read': 'all' },
};
const session = (token: string): AuthSession => ({ accessToken: token, expiresIn: 900, user });

describe('TokenStore', () => {
  let tokens: TokenStore;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    tokens = TestBed.inject(TokenStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('shares one refresh request between concurrent callers', () => {
    const results: string[] = [];
    tokens.refresh().subscribe((u) => results.push(u.id));
    tokens.refresh().subscribe((u) => results.push(u.id));
    const req = http.expectOne('/api/v1/auth/refresh');
    expect(req.request.headers.get('X-Requested-With')).toBe('BuildFlow');
    req.flush({ data: session('t1') });
    expect(results).toEqual(['u1', 'u1']);
    expect(tokens.accessToken).toBe('t1');

    tokens.refresh().subscribe();
    http.expectOne('/api/v1/auth/refresh').flush({ data: session('t2') });
    expect(tokens.accessToken).toBe('t2');
  });

  it('forgets the token when refreshing fails', () => {
    tokens.accept(session('old'));
    let failed = false;
    tokens.refresh().subscribe({ error: () => (failed = true) });
    http.expectOne('/api/v1/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(failed).toBe(true);
    expect(tokens.accessToken).toBeNull();
  });

  it('renews a minute before expiry and reports the fresh user', () => {
    const renewed = vi.fn();
    tokens.onRenewed = renewed;
    tokens.accept(session('t1'));
    vi.advanceTimersByTime(839_000);
    http.expectNone('/api/v1/auth/refresh');
    vi.advanceTimersByTime(1_000);
    http.expectOne('/api/v1/auth/refresh').flush({ data: session('t2') });
    expect(renewed).toHaveBeenCalledWith(user);
    expect(tokens.accessToken).toBe('t2');
  });

  it('reports an ended session when background renewal fails', () => {
    const expired = vi.fn();
    tokens.onExpired = expired;
    tokens.accept(session('t1'));
    vi.advanceTimersByTime(840_000);
    http.expectOne('/api/v1/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(expired).toHaveBeenCalled();
  });
});
