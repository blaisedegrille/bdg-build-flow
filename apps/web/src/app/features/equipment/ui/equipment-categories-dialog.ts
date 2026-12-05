import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { EquipmentCategory } from '@buildflow/contracts';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { subtreeIds, treeOptions } from '../../catalog/ui/tree-options';
import { EquipmentApi } from '../data-access/equipment.api';

/** Lists equipment categories as a tree; adds, renames, moves and deletes them in place. */
@Component({
  selector: 'bf-equipment-categories-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Eszközkategóriák</h2>
    <mat-dialog-content>
      @if (error()) {
        <p class="alert" role="alert">{{ error() }}</p>
      }
      <ul class="tree">
        @for (o of options(); track o.node.id) {
          <li [style.padding-left.px]="o.depth * 20" [class.editing]="editing()?.id === o.node.id">
            <span class="name">{{ o.node.name }}</span>
            <span class="secondary">{{ o.node.equipmentCount }}</span>
            <button
              mat-icon-button
              type="button"
              (click)="edit(o.node)"
              i18n-aria-label
              aria-label="Szerkesztés"
            >
              <mat-icon svgIcon="edit" />
            </button>
            <button
              mat-icon-button
              type="button"
              (click)="remove(o.node)"
              [disabled]="o.node.equipmentCount > 0"
              i18n-aria-label
              aria-label="Törlés"
            >
              <mat-icon svgIcon="delete" />
            </button>
          </li>
        } @empty {
          <li class="secondary" i18n>Még nincs kategória.</li>
        }
      </ul>
      <form [formGroup]="form" (ngSubmit)="save()" class="grid" novalidate>
        <mat-form-field>
          <mat-label>
            @if (editing()) {
              <ng-container i18n>Kategória neve</ng-container>
            } @else {
              <ng-container i18n>Új kategória</ng-container>
            }
          </mat-label>
          <input matInput formControlName="name" />
          @if (form.controls.name.hasError('server')) {
            <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field>
          <mat-label i18n>Szülő</mat-label>
          <mat-select formControlName="parentId">
            <mat-option [value]="null" i18n>Legfelső szint</mat-option>
            @for (o of parentOptions(); track o.node.id) {
              <mat-option [value]="o.node.id">{{ o.path }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <div class="wide actions">
          @if (editing()) {
            <button mat-button type="button" (click)="reset()" i18n>Mégse</button>
          }
          <button mat-flat-button type="submit" [disabled]="saving() || form.invalid">
            @if (editing()) {
              <ng-container i18n>Mentés</ng-container>
            } @else {
              <ng-container i18n>Hozzáadás</ng-container>
            }
          </button>
        </div>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [mat-dialog-close]="changed()" i18n>Bezárás</button>
    </mat-dialog-actions>
  `,
  styles: [
    DIALOG_STYLES,
    `
      .tree {
        list-style: none;
        margin: 0 0 16px;
        padding: 0;
      }
      .tree li {
        display: flex;
        align-items: center;
        gap: 8px;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }
      .tree li.editing {
        background: var(--mat-sys-secondary-container);
      }
      .name {
        flex: 1;
      }
      .actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
      }
    `,
  ],
})
export class EquipmentCategoriesDialog {
  private readonly api = inject(EquipmentApi);
  protected readonly categories = rxResource({ stream: () => this.api.categories() });
  protected readonly options = computed(() => treeOptions(this.categories.value() ?? []));
  protected readonly editing = signal<EquipmentCategory | null>(null);
  protected readonly parentOptions = computed(() => {
    const editing = this.editing();
    const all = this.categories.value() ?? [];
    const blocked = editing ? subtreeIds(all, editing.id) : new Set<string>();
    return this.options().filter((o) => !blocked.has(o.node.id));
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly changed = signal(false);

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    parentId: new FormControl<string | null>(null),
  });

  protected edit(c: EquipmentCategory): void {
    this.editing.set(c);
    this.form.reset({ name: c.name, parentId: c.parentId });
  }

  protected reset(): void {
    this.editing.set(null);
    this.form.reset({ name: '', parentId: null });
  }

  protected save(): void {
    if (this.form.invalid) return;
    const editing = this.editing();
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.api
      .saveCategory(editing?.id ?? null, {
        name: v.name.trim(),
        parentId: v.parentId,
        ...(editing ? { version: editing.version } : {}),
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.changed.set(true);
          this.reset();
          this.categories.reload();
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  protected remove(c: EquipmentCategory): void {
    this.error.set(null);
    this.api.removeCategory(c.id).subscribe({
      next: () => {
        this.changed.set(true);
        if (this.editing()?.id === c.id) this.reset();
        this.categories.reload();
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  private fail(error: unknown): void {
    this.saving.set(false);
    const unmatched = applyFieldErrors(this.form, problemOf(error));
    if (unmatched.length) this.error.set(unmatched.join(' '));
    else if (!problemOf(error)?.errors?.length) this.error.set(generalErrorMessage(error));
  }
}
