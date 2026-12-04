import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ListResponse, UserSummary } from '@buildflow/contracts';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { provideIcons } from '../../../core/ui/icons';
import { providePaginatorIntl } from '../../../core/ui/material-intl';
import { UsersPage } from './users-page';

const users: ListResponse<UserSummary> = {
  data: [
    {
      id: 'u1',
      email: 'a@pelda.hu',
      fullName: 'Kovács Anna',
      isActive: true,
      roles: [{ key: 'owner', name: 'Tulajdonos' }],
      employeeId: null,
      lastLoginAt: null,
      hasPassword: true,
    },
    {
      id: 'u2',
      email: 'b@pelda.hu',
      fullName: 'Nagy Péter',
      isActive: true,
      roles: [],
      employeeId: null,
      lastLoginAt: null,
      hasPassword: false,
    },
    {
      id: 'u3',
      email: 'c@pelda.hu',
      fullName: 'Szabó Gábor',
      isActive: false,
      roles: [],
      employeeId: null,
      lastLoginAt: null,
      hasPassword: true,
    },
  ],
  meta: { page: 1, pageSize: 25, total: 3 },
};

describe('UsersPage', () => {
  async function render(permissions: Record<string, string>) {
    TestBed.configureTestingModule({
      imports: [UsersPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideIcons(),
        providePaginatorIntl(),
        provideMockStore({
          initialState: {
            auth: { status: 'authenticated', user: null, loginPending: false, loginError: null },
          },
        }),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(MockStore).setState({
      auth: {
        status: 'authenticated',
        user: { id: 'me', email: 'x', fullName: 'X', employeeId: null, roles: [], permissions },
        loginPending: false,
        loginError: null,
      },
    });
    const fixture = TestBed.createComponent(UsersPage);
    TestBed.tick();
    http.expectOne((r) => r.url === '/api/v1/users').flush(users);
    http.expectOne('/api/v1/roles').flush({ data: [], meta: { page: 1, pageSize: 0, total: 0 } });
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists users with their status and Hungarian paging', async () => {
    const el = await render({ 'users.read': 'all' });
    const statuses = [...el.querySelectorAll('td.mat-column-status')].map((td) =>
      td.textContent?.trim(),
    );
    expect(statuses).toEqual(['Aktív', 'Meghívva', 'Letiltva']);
    expect(el.querySelector('.mat-mdc-paginator-range-label')?.textContent?.trim()).toBe('1–3 / 3');
  });

  it('offers inviting only to user managers', async () => {
    const readOnly = await render({ 'users.read': 'all' });
    expect(readOnly.textContent).not.toContain('Új felhasználó');
  });

  it('shows the invite button to user managers', async () => {
    const manager = await render({ 'users.read': 'all', 'users.manage': 'all' });
    expect(manager.textContent).toContain('Új felhasználó');
  });
});
