import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { PageHeader } from '../../shared/ui/page-header';
import { selectUser } from '../../store/auth/auth.feature';

/** Placeholder until the Phase 2 dashboard: greets the user. */
@Component({
  selector: 'bf-dashboard-page',
  imports: [PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bf-page-header
      [title]="greeting()"
      i18n-subtitle
      subtitle="Itt jelennek majd meg a projektjeid, feladataid és a fontos számok."
    />
  `,
})
export class DashboardPage {
  private readonly user = inject(Store).selectSignal(selectUser);
  protected readonly greeting = computed(() => {
    const first = this.user()?.fullName.split(/\s+/).at(-1) ?? '';
    return $localize`Üdv, ${first}:name:!`;
  });
}
