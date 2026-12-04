import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatSortModule, type Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { type PasswordLink, type UserSummary, hasPermission } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { type Observable, firstValueFrom } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { PAGE_SIZES, sortParam, sortState } from '../../../shared/data/list-query';
import { injectUrlListState } from '../../../shared/data/url-list-state';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { PageHeader } from '../../../shared/ui/page-header';
import {
  PasswordLinkDialog,
  type PasswordLinkDialogData,
} from '../../../shared/ui/password-link-dialog';
import { selectPermissions } from '../../../store/auth/auth.feature';
import { UsersApi } from '../data-access/users.api';
import { UserDialog, type UserDialogData, type UserDialogResult } from '../ui/user-dialog';

@Component({
  selector: 'bf-users-page',
  imports: [
    DatePipe,
    PageHeader,
    HasPermissionDirective,
    MatTableModule,
    MatSortModule,
    MatPaginatorModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './users-page.html',
  styleUrl: '../../../shared/ui/list-page.scss',
})
export class UsersPage {
  private readonly api = inject(UsersApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly grants = inject(Store).selectSignal(selectPermissions);
  protected readonly canManage = computed(() => hasPermission(this.grants(), 'users.manage'));

  protected readonly list = injectUrlListState();
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly columns = ['fullName', 'roles', 'status', 'lastLoginAt'];

  protected readonly users = rxResource({
    params: () => this.list.query(),
    stream: ({ params }) => this.api.list(params),
  });
  private readonly roles = rxResource({ stream: () => this.api.roles() });

  protected readonly rows = computed(() => this.users.value()?.data ?? []);
  protected readonly total = computed(() => this.users.value()?.meta.total ?? 0);
  protected readonly sort = computed(() => sortState(this.list.query().sort));
  protected readonly error = computed(() => {
    const error = this.users.error() ?? this.roles.error();
    return error ? generalErrorMessage(error) : null;
  });

  protected onSort(sort: Sort): void {
    const value = sortParam(sort.active, sort.direction);
    this.list.update(value ? { sort: value } : { sort: undefined });
  }

  protected onPage(event: PageEvent): void {
    this.list.update({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected async open(summary: UserSummary | null): Promise<void> {
    if (summary && !this.canManage()) return;
    try {
      const roles = this.roles.value() ?? (await firstValueFrom(this.api.roles()));
      const user = summary ? await firstValueFrom(this.api.get(summary.id)) : null;
      const result = await firstValueFrom(
        this.dialog
          .open<UserDialog, UserDialogData, UserDialogResult>(UserDialog, {
            data: { user, roles },
            width: '560px',
            maxWidth: '95vw',
          })
          .afterClosed(),
      );
      if (!result) return;
      if (result.kind === 'created') {
        this.users.reload();
        this.showLink(result.response.passwordLink, result.response.user.fullName, 'invite');
      } else if (result.kind === 'updated') {
        this.users.reload();
        this.snackBar.open($localize`Mentve.`, undefined, { duration: 3000 });
      } else {
        const link = await firstValueFrom(
          this.api.createPasswordLink(result.user.id) as Observable<PasswordLink>,
        );
        this.showLink(link, result.user.fullName, result.user.hasPassword ? 'reset' : 'invite');
      }
    } catch (error) {
      this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 });
    }
  }

  private showLink(link: PasswordLink, fullName: string, kind: 'invite' | 'reset'): void {
    this.dialog.open<PasswordLinkDialog, PasswordLinkDialogData>(PasswordLinkDialog, {
      data: { link, fullName, kind },
      width: '560px',
      maxWidth: '95vw',
    });
  }
}
