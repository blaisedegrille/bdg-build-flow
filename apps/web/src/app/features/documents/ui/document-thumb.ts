import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  signal,
  type OnInit,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { DocumentsApi } from '../data-access/documents.api';
import { fileIcon } from './document-format';

/** An image preview (loaded with auth as a blob) or the file type's icon. */
@Component({
  selector: 'bf-document-thumb',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (url(); as u) {
      <img [src]="u" alt="" />
    } @else {
      <mat-icon [svgIcon]="icon()" />
    }
  `,
  styles: `
    :host {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      border-radius: 8px;
      overflow: hidden;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      flex: none;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  `,
})
export class DocumentThumb implements OnInit {
  private readonly api = inject(DocumentsApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly documentId = input.required<string>();
  readonly mimeType = input.required<string>();
  protected readonly url = signal<string | null>(null);
  protected readonly icon = () => fileIcon(this.mimeType());

  ngOnInit(): void {
    if (!this.mimeType().startsWith('image/')) return;
    const sub = this.api.download(this.documentId()).subscribe({
      next: (blob) => {
        const objectUrl = URL.createObjectURL(blob);
        this.destroyRef.onDestroy(() => URL.revokeObjectURL(objectUrl));
        this.url.set(objectUrl);
      },
      error: () => this.url.set(null),
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }
}
