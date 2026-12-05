import { BreakpointObserver } from '@angular/cdk/layout';
import { ChangeDetectionStrategy, Component, computed, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { hasPermission } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { map } from 'rxjs';
import { BrandMark } from '../../shared/ui/brand-mark';
import { AuthActions } from '../../store/auth/auth.actions';
import { selectPermissions, selectUser } from '../../store/auth/auth.feature';
import { ThemeService, type ThemePreference } from '../theming/theme.service';
import { SyncStatus } from '../pwa/sync-status';
import { NotificationBell } from './notification-bell';
import { NAVIGATION } from './navigation';

/** The signed-in frame: menu, top bar and the routed page. */
@Component({
  selector: 'bf-shell',
  imports: [
    NotificationBell,
    SyncStatus,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatSidenavModule,
    MatToolbarModule,
    MatListModule,
    MatIconModule,
    MatButtonModule,
    MatMenuModule,
    MatDividerModule,
    MatTooltipModule,
    BrandMark,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  private readonly store = inject(Store);
  protected readonly theme = inject(ThemeService);
  private readonly sidenav = viewChild.required(MatSidenav);

  protected readonly user = this.store.selectSignal(selectUser);
  private readonly grants = this.store.selectSignal(selectPermissions);

  protected readonly handset = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 959.98px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  protected readonly navigation = computed(() => {
    const grants = this.grants();
    return NAVIGATION.map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !item.permission || hasPermission(grants, item.permission),
      ),
    })).filter((group) => group.items.length > 0);
  });

  protected readonly initials = computed(() =>
    (this.user()?.fullName ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join(''),
  );

  protected readonly themeOptions: {
    value: ThemePreference;
    label: string;
    icon: 'light_mode' | 'dark_mode' | 'brightness_auto';
  }[] = [
    { value: 'light', label: $localize`Világos`, icon: 'light_mode' },
    { value: 'dark', label: $localize`Sötét`, icon: 'dark_mode' },
    { value: 'system', label: $localize`Rendszer szerint`, icon: 'brightness_auto' },
  ];

  protected closeOnHandset(): void {
    if (this.handset()) void this.sidenav().close();
  }

  protected logout(): void {
    this.store.dispatch(AuthActions.logout());
  }
}
