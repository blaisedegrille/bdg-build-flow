import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { CostEstimate, EstimateSection } from '@buildflow/contracts';
import { catchError, of } from 'rxjs';
import { DialogSaveState } from '../../../shared/forms/dialog-save-state';
import { DIALOG_STYLES } from '../../../shared/ui/dialog-styles';
import { CatalogApi } from '../../catalog/data-access/catalog.api';
import { treeOptions } from '../../catalog/ui/tree-options';
import { EstimatesApi } from '../data-access/estimates.api';

export interface SectionDialogData {
  estimateId: string;
  version: number;
  section?: EstimateSection;
}

/** Adds or renames a section; choosing a work category fills in its code and name. */
@Component({
  selector: 'bf-section-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data.section) {
        <ng-container i18n>Fejezet szerkesztése</ng-container>
      } @else {
        <ng-container i18n>Új fejezet</ng-container>
      }
    </h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (state.error()) {
          <p class="alert" role="alert">{{ state.error() }}</p>
        }
        <div class="grid">
          <mat-form-field class="wide">
            <mat-label i18n>Munkakategória</mat-label>
            <mat-select formControlName="workCategoryId" (valueChange)="categoryChosen($event)">
              <mat-option [value]="null" i18n>Nincs</mat-option>
              @for (o of categories(); track o.node.id) {
                <mat-option [value]="o.node.id">{{ o.path }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label i18n>Kód</mat-label>
            <input matInput formControlName="code" />
          </mat-form-field>
          <mat-form-field class="name">
            <mat-label i18n>Megnevezés</mat-label>
            <input matInput formControlName="name" />
            @if (form.controls.name.hasError('required')) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
        <button mat-flat-button type="submit" [disabled]="state.saving()" i18n>Mentés</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    ${DIALOG_STYLES}
    .grid {
      grid-template-columns: 120px 1fr;
    }
  `,
})
export class SectionDialog {
  protected readonly data = inject<SectionDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(EstimatesApi);
  private readonly workCategories = toSignal(
    inject(CatalogApi)
      .workCategories()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );
  protected readonly categories = computed(() =>
    treeOptions(this.workCategories(), (c) => `${c.code} ${c.name}`),
  );

  protected readonly form = new FormGroup({
    workCategoryId: new FormControl<string | null>(this.data.section?.workCategoryId ?? null),
    code: new FormControl(this.data.section?.code ?? '', {
      nonNullable: true,
      validators: Validators.maxLength(30),
    }),
    name: new FormControl(this.data.section?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
  });
  protected readonly state = new DialogSaveState<CostEstimate>(this.form, inject(MatDialogRef));

  protected categoryChosen(id: string | null): void {
    const c = this.workCategories().find((x) => x.id === id);
    if (!c) return;
    this.form.patchValue({ code: c.code, name: c.name });
  }

  protected save(): void {
    const v = this.form.getRawValue();
    const body = {
      version: this.data.version,
      code: v.code.trim() || null,
      name: v.name.trim(),
      workCategoryId: v.workCategoryId,
    };
    this.state.run(() =>
      this.data.section
        ? this.api.updateSection(this.data.estimateId, this.data.section.id, body)
        : this.api.addSection(this.data.estimateId, body),
    );
  }
}
