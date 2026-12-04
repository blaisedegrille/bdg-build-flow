import { Directive, TemplateRef, ViewContainerRef, effect, inject, input } from '@angular/core';
import type { PermissionKey, PermissionScope } from '@buildflow/contracts';
import { hasPermission } from '@buildflow/contracts';
import { Store } from '@ngrx/store';
import { selectPermissions } from '../../store/auth/auth.feature';

/**
 * Shows its content only when the user holds the permission:
 * `<button *bfHasPermission="'users.manage'">…</button>`.
 * Hiding is for convenience; the API enforces every permission.
 */
@Directive({ selector: '[bfHasPermission]' })
export class HasPermissionDirective {
  readonly bfHasPermission = input.required<PermissionKey>();
  readonly bfHasPermissionScope = input<PermissionScope>('own');

  private readonly grants = inject(Store).selectSignal(selectPermissions);
  private readonly template = inject(TemplateRef<unknown>);
  private readonly container = inject(ViewContainerRef);
  private shown = false;

  constructor() {
    effect(() => {
      const show = hasPermission(
        this.grants(),
        this.bfHasPermission(),
        this.bfHasPermissionScope(),
      );
      if (show && !this.shown) this.container.createEmbeddedView(this.template);
      if (!show && this.shown) this.container.clear();
      this.shown = show;
    });
  }
}
