import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { selectBranding } from '../../store/branding/branding.feature';

/** The company's logo, or its initial on the brand colour when there is no logo. */
@Component({
  selector: 'bf-brand-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (branding().logoUrl && !logoFailed()) {
      <img
        [src]="branding().logoUrl"
        [alt]="branding().name"
        [style.height.px]="size()"
        (error)="logoFailed.set(true)"
      />
    } @else {
      <span
        class="mark"
        aria-hidden="true"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.font-size.px]="size() * 0.5"
      >
        {{ initial() }}
      </span>
    }
    @if (showName()) {
      <span class="name">{{ branding().name }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    img {
      max-width: 180px;
      object-fit: contain;
    }
    .mark {
      display: grid;
      place-items: center;
      flex: none;
      border-radius: 22%;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      font-weight: 700;
    }
    .name {
      font: var(--mat-sys-title-large);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class BrandMark {
  readonly size = input(32);
  readonly showName = input(true);
  protected readonly branding = inject(Store).selectSignal(selectBranding);
  protected readonly logoFailed = signal(false);
  protected readonly initial = computed(
    () => this.branding().name.trim().charAt(0).toUpperCase() || 'B',
  );
}
