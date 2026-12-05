import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideMockStore } from '@ngrx/store/testing';
import { selectUser } from '../../store/auth/auth.feature';
import { Connectivity } from '../../core/pwa/connectivity';
import { NotesPanel } from './notes-panel';
import { ReasonDialog } from './reason-dialog';

/** A <form> must be handled by Angular: the browser's own submit reloads the page. */
function submit(form: HTMLFormElement): Event {
  const event = new Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(event);
  return event;
}

describe('form submit handling', () => {
  it('adds a note without reloading the page', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ selectors: [{ selector: selectUser, value: { id: 'u1' } }] }),
        { provide: Connectivity, useValue: { online: () => true } },
      ],
    });
    const fixture = TestBed.createComponent(NotesPanel);
    fixture.componentRef.setInput('parentPath', 'projects/p1');
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/projects/p1/notes').flush({ data: [], meta: {} });

    const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'Holnap kezdünk';
    textarea.dispatchEvent(new Event('input'));
    const event = submit(fixture.nativeElement.querySelector('form'));

    expect(event.defaultPrevented).toBe(true);
    const post = http.expectOne((r) => r.method === 'POST');
    expect(post.request.body).toMatchObject({ body: 'Holnap kezdünk' });
    expect(post.request.body.clientRef).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('confirms a reason dialog without reloading the page', () => {
    const close = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { title: 'Sztornó', confirm: 'Sztornó' } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(ReasonDialog);
    fixture.detectChanges();
    const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'Téves rögzítés';
    textarea.dispatchEvent(new Event('input'));
    const event = submit(fixture.nativeElement.querySelector('form'));

    expect(event.defaultPrevented).toBe(true);
    expect(close).toHaveBeenCalledWith('Téves rögzítés');
  });
});
