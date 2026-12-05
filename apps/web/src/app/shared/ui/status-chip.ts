import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { readableOn } from '@buildflow/contracts';

/** A coloured pill for a configurable project status; text colour keeps contrast. */
@Component({
  selector: 'bf-status-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span [style.background]="color()" [style.color]="text()">{{ name() }}</span>`,
  styles: `
    span {
      display: inline-block;
      padding: 2px 10px;
      border-radius: 999px;
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
    }
  `,
})
export class StatusChip {
  readonly name = input.required<string>();
  readonly color = input.required<string>();
  protected readonly text = computed(() => readableOn(this.color()));
}
