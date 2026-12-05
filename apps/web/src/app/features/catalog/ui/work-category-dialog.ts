import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import type { WorkCategory } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CatalogApi } from '../data-access/catalog.api';
import { subtreeIds, treeOptions } from './tree-options';

export interface WorkCategoryDialogData {
  category: WorkCategory | null;
  all: WorkCategory[];
}

const CODE = /^[\p{L}\p{N}][\p{L}\p{N}._\-/]*$/u;

@Component({
  selector: 'bf-work-category-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (category) {
        <ng-container i18n>Munkakategória szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új munkakategória</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Szülő kategória</mat-label>
            <mat-select formControlName="parentId">
              <mat-option [value]="null" i18n>Legfelső szint</mat-option>
              @for (o of parents(); track o.node.id) {
                <mat-option [value]="o.node.id">{{ o.path }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kód</mat-label>
            <input matInput formControlName="code" placeholder="42" />
            @if (form.controls.code.hasError('pattern')) {
              <mat-error i18n>Betű, szám, . _ - /</mat-error>
            } @else if (form.controls.code.hasError('server')) {
              <mat-error>{{ form.controls.code.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Sorrend</mat-label>
            <input matInput type="number" formControlName="sortOrder" />
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label i18n>Megnevezés</mat-label>
            <input
              matInput
              formControlName="name"
              i18n-placeholder
              placeholder="pl. Hideg- és melegburkolás"
            />
          </mat-form-field>
          @if (category) {
            <mat-slide-toggle formControlName="isActive" class="wide" i18n>Aktív</mat-slide-toggle>
          }
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Mentés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class WorkCategoryDialog {
  private readonly data = inject<WorkCategoryDialogData>(MAT_DIALOG_DATA);
  protected readonly category = this.data.category;
  private readonly api = inject(CatalogApi);
  private readonly label = (c: WorkCategory) => `${c.code} ${c.name}`;
  protected readonly parents = computed(() => {
    const blocked = this.category ? subtreeIds(this.data.all, this.category.id) : new Set<string>();
    return treeOptions(this.data.all, this.label).filter((o) => !blocked.has(o.node.id));
  });

  protected readonly form = new FormGroup({
    parentId: new FormControl<string | null>(this.category?.parentId ?? null),
    code: new FormControl(this.category?.code ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(30), Validators.pattern(CODE)],
    }),
    name: new FormControl(this.category?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    sortOrder: new FormControl<number | null>(this.category?.sortOrder ?? 100, {
      validators: [Validators.min(0), Validators.max(100000)],
    }),
    isActive: new FormControl(this.category?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<WorkCategory>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.api.saveWorkCategory(this.category?.id ?? null, {
        parentId: v.parentId,
        code: v.code.trim(),
        name: v.name.trim(),
        sortOrder: v.sortOrder ?? 100,
        isActive: v.isActive,
        ...(this.category ? { version: this.category.version } : {}),
      }),
    );
  }
}
