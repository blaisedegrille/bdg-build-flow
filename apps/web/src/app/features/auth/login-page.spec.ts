import { DEFAULT_BRANDING } from '../../store/branding/branding.feature';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { AuthActions } from '../../store/auth/auth.actions';
import { initialAuthState } from '../../store/auth/auth.feature';
import { LoginPage } from './login-page';

describe('LoginPage', () => {
  let store: MockStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        provideMockStore({
          initialState: {
            branding: { branding: DEFAULT_BRANDING, loaded: true },
            auth: { ...initialAuthState, status: 'anonymous' },
          },
        }),
      ],
    });
    store = TestBed.inject(MockStore);
    vi.spyOn(store, 'dispatch');
  });

  async function render() {
    const fixture = TestBed.createComponent(LoginPage);
    fixture.componentRef.setInput('returnUrl', '/admin/users');
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  function type(el: HTMLElement, selector: string, value: string): void {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('does not submit an incomplete form', async () => {
    const { fixture, el } = await render();
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Add meg az e-mail-címed.');
  });

  it('signs in with the entered credentials and the return address', async () => {
    const { el } = await render();
    type(el, 'input[type=email]', 'anna@pelda.hu');
    type(el, 'input[autocomplete=current-password]', 'egy hosszú jelszó');
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    expect(store.dispatch).toHaveBeenCalledWith(
      AuthActions.login({
        credentials: { email: 'anna@pelda.hu', password: 'egy hosszú jelszó' },
        returnUrl: '/admin/users',
      }),
    );
  });

  it('shows the login error as an alert', async () => {
    store.setState({
      branding: { branding: DEFAULT_BRANDING, loaded: true },
      auth: {
        ...initialAuthState,
        status: 'anonymous',
        loginError: 'Hibás e-mail-cím vagy jelszó.',
      },
    });
    const { el } = await render();
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'Hibás e-mail-cím vagy jelszó.',
    );
  });
});
