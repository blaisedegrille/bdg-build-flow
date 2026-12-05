import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { PROJECT_STATUS_CATEGORIES, type Project } from '@buildflow/contracts';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { StatusChip } from '../../../shared/ui/status-chip';
import { SettingsApi } from '../../settings/data-access/settings.api';
import { STATUS_CATEGORY_LABELS } from '../../settings/ui/reference-labels';
import { ProjectsApi } from '../data-access/projects.api';

@Component({
  selector: 'bf-status-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    StatusChip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title i18n>Státusz módosítása</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <p class="current">
          <ng-container i18n>Jelenleg:</ng-container>
          <bf-status-chip [name]="project.status.name" [color]="project.status.color" />
        </p>
        <mat-form-field class="full">
          <mat-label i18n>Új státusz</mat-label>
          <mat-select formControlName="statusId">
            @for (group of groups(); track group.category) {
              <mat-optgroup [label]="group.label">
                @for (s of group.statuses; track s.id) {
                  <mat-option [value]="s.id" [disabled]="s.id === project.status.id">{{
                    s.name
                  }}</mat-option>
                }
              </mat-optgroup>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field class="full">
          <mat-label i18n>Megjegyzés</mat-label>
          <textarea
            matInput
            formControlName="comment"
            rows="2"
            i18n-placeholder
            placeholder="pl. aláírt szerződés megérkezett"
          ></textarea>
        </mat-form-field>
        <p class="hint" i18n>
          „Folyamatban” kategóriánál a tényleges kezdés, „Lezárva” kategóriánál a befejezés napja
          automatikusan kitöltődik, ha még üres.
        </p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving() || form.invalid" i18n>
          Mentés
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .full {
      width: 100%;
    }
    .current {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .hint {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .alert {
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
  `,
})
export class StatusDialog {
  protected readonly project = inject<Project>(MAT_DIALOG_DATA);
  private readonly api = inject(ProjectsApi);
  private readonly settings = inject(SettingsApi);
  private readonly statuses = rxResource({ stream: () => this.settings.projectStatuses() });
  protected readonly groups = computed(() =>
    PROJECT_STATUS_CATEGORIES.map((category) => ({
      category,
      label: STATUS_CATEGORY_LABELS[category],
      statuses: (this.statuses.value() ?? []).filter((s) => s.category === category),
    })).filter((g) => g.statuses.length > 0),
  );
  protected readonly form = new FormGroup({
    statusId: new FormControl<string | null>(null, Validators.required),
    comment: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(1000)] }),
  });
  protected readonly state = new DialogSaveState<Project>(this.form, inject(MatDialogRef));

  protected save(): void {
    const v = this.form.getRawValue();
    if (!v.statusId) return;
    this.state.run(() =>
      this.api.changeStatus(this.project.id, {
        version: this.project.version,
        statusId: v.statusId!,
        comment: v.comment.trim() || null,
      }),
    );
  }
}
