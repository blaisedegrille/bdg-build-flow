import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

export interface DecisionDialogData {
  decision: 'accepted' | 'rejected';
  quotationNo: string;
}

/** Asks for an optional note before recording acceptance or rejection; closes with the note. */
@Component({
  selector: 'bf-decision-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      @if (data.decision === 'accepted') {
        <ng-container i18n>Ajánlat elfogadva</ng-container>
      } @else {
        <ng-container i18n>Ajánlat elutasítva</ng-container>
      }
    </h2>
    <mat-dialog-content>
      <p>
        @if (data.decision === 'accepted') {
          <ng-container i18n
            >A(z) {{ data.quotationNo }} ajánlatot az ügyfél elfogadta. Ez a változat ezután nem
            módosítható; eltérésekre pótmunka-ajánlat készíthető. Ha nincs még projekt, létrejön; a
            költségvetéssel készült ajánlatból a projekt költségkerete és tervezett anyagszükséglete
            is.</ng-container
          >
        } @else {
          <ng-container i18n
            >A(z) {{ data.quotationNo }} ajánlatot az ügyfél elutasította. Később új változat
            indítható belőle.</ng-container
          >
        }
      </p>
      <mat-form-field class="full">
        <mat-label i18n>Megjegyzés</mat-label>
        <textarea
          matInput
          [formControl]="note"
          rows="3"
          i18n-placeholder
          placeholder="pl. aláírt példány megérkezett"
        ></textarea>
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close i18n>Mégse</button>
      <button
        mat-flat-button
        type="button"
        [mat-dialog-close]="{ note: note.value.trim() || null }"
        i18n
      >
        Rögzítés
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .full {
      width: 100%;
    }
  `,
})
export class DecisionDialog {
  protected readonly data = inject<DecisionDialogData>(MAT_DIALOG_DATA);
  protected readonly note = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(2000)],
  });
}
