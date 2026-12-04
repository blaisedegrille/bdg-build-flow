import { DEFAULT_BRANDING } from '../../store/branding/branding.feature';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { CurrentUser } from '@buildflow/contracts';
import { provideMockStore } from '@ngrx/store/testing';
import { provideIcons } from '../ui/icons';
import { Shell } from './shell';

function setup(permissions: CurrentUser['permissions']) {
  const user: CurrentUser = {
    id: 'u1',
    email: 'anna@pelda.hu',
    fullName: 'Kovács Anna',
    employeeId: null,
    roles: [],
    permissions,
  };
  TestBed.configureTestingModule({
    imports: [Shell],
    providers: [
      provideRouter([]),
      provideIcons(),
      provideMockStore({
        initialState: {
          branding: { branding: DEFAULT_BRANDING, loaded: true },
          auth: { status: 'authenticated', user, loginPending: false, loginError: null },
        },
      }),
    ],
  });
}

async function menuLabels(): Promise<string[]> {
  const fixture = TestBed.createComponent(Shell);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return [...el.querySelectorAll('nav a')].map((a) => a.textContent?.trim() ?? '');
}

describe('Shell', () => {
  it('shows only the menu items the user may open', async () => {
    setup({ 'employees.read': 'all' });
    expect(await menuLabels()).toEqual(['Irányítópult', 'Munkatársak']);
  });

  it('shows the administration menu to user managers', async () => {
    setup({ 'employees.read': 'all', 'users.read': 'all' });
    expect(await menuLabels()).toEqual(['Irányítópult', 'Munkatársak', 'Felhasználók']);
  });
});
