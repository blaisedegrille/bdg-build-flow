import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import {
  PROJECT_STATUS_CATEGORIES,
  type ProjectStatus,
  type ProjectStatusCategory,
} from '@buildflow/contracts';
import { SettingsApi } from '../data-access/settings.api';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { STATUS_CATEGORY_LABELS } from './reference-labels';

/** A key from the name: "Felmérés alatt" → "felmeres_alatt". */
export function statusKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 's_$1')
    .slice(0, 40);
}

@Component({
  selector: 'bf-project-status-dialog',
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
      @if (status) {
        <ng-container i18n>Projektstátusz szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új projektstátusz</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <p class="note" i18n>
          A kategória határozza meg, mit jelent a státusz (pl. a „Folyamatban” kategóriájú
          projekteken lehet munkát rögzíteni). Létrehozás után nem módosítható.
        </p>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Megnevezés</mat-label>
            <input matInput formControlName="name" />
            @if (form.controls.name.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            } @else if (form.controls.name.hasError('server')) {
              <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kategória</mat-label>
            <mat-select formControlName="category">
              @for (c of categories; track c) {
                <mat-option [value]="c">{{ categoryLabels[c] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Sorrend</mat-label>
            <input matInput type="number" formControlName="sortOrder" min="0" max="10000" />
          </mat-form-field>
          <div class="color wide">
            <input type="color" formControlName="color" i18n-aria-label aria-label="Szín" />
            <span class="badge" [style.background]="form.controls.color.value">{{
              form.controls.name.value || '…'
            }}</span>
          </div>
          @if (status) {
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
  styles: [
    DIALOG_STYLES,
    `
      .color {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 16px;
      }
      input[type='color'] {
        width: 48px;
        height: 40px;
        padding: 0;
        border: 1px solid var(--mat-sys-outline-variant);
        border-radius: 8px;
        background: none;
      }
      .badge {
        padding: 2px 12px;
        border-radius: 12px;
        color: #fff;
        font: var(--mat-sys-label-large);
        text-shadow: 0 0 2px rgb(0 0 0 / 60%);
      }
    `,
  ],
})
export class ProjectStatusDialog {
  protected readonly status = inject<ProjectStatus | null>(MAT_DIALOG_DATA);
  private readonly api = inject(SettingsApi);
  protected readonly categories = PROJECT_STATUS_CATEGORIES;
  protected readonly categoryLabels = STATUS_CATEGORY_LABELS;

  protected readonly form = new FormGroup({
    name: new FormControl(this.status?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50)],
    }),
    category: new FormControl<ProjectStatusCategory>(
      { value: this.status?.category ?? 'active', disabled: !!this.status },
      { nonNullable: true },
    ),
    color: new FormControl(this.status?.color ?? '#607d8b', { nonNullable: true }),
    sortOrder: new FormControl(this.status?.sortOrder ?? 100, { nonNullable: true }),
    isActive: new FormControl(this.status?.isActive ?? true, { nonNullable: true }),
  });
  protected readonly state = new DialogSaveState<ProjectStatus>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    this.state.run(() =>
      this.status
        ? this.api.updateProjectStatus(this.status.id, {
            version: this.status.version,
            name: v.name,
            color: v.color,
            sortOrder: v.sortOrder,
            isActive: v.isActive,
          })
        : this.api.createProjectStatus({
            key: `${statusKey(v.name) || 'status'}_${Date.now().toString(36).slice(-4)}`,
            name: v.name,
            category: v.category,
            color: v.color,
            sortOrder: v.sortOrder,
          }),
    );
  }
}
