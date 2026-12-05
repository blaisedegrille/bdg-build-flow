import { HttpErrorResponse } from '@angular/common/http';
import type { AbstractControl, FormGroup } from '@angular/forms';
import { type FieldError, PROBLEM_TYPES, type ProblemDetails } from '@buildflow/contracts';

/** The RFC 9457 problem body of a failed API call, if it has one. */
export function problemOf(error: unknown): ProblemDetails | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const body = error.error as Partial<ProblemDetails> | null;
  return body && typeof body === 'object' && typeof body.status === 'number'
    ? (body as ProblemDetails)
    : null;
}

/** Hungarian text for the field error codes the API sends; falls back to the API message. */
export function fieldErrorMessage(error: FieldError): string {
  switch (error.code) {
    case 'passwordTooShort':
      return $localize`A jelszó legalább 12 karakter legyen.`;
    case 'passwordTooLong':
      return $localize`A jelszó legfeljebb 128 karakter lehet.`;
    case 'passwordTooCommon':
      return $localize`Ez a jelszó túl könnyen kitalálható.`;
    case 'passwordContainsPersonalInfo':
      return $localize`A jelszó nem tartalmazhatja a neved vagy az e-mail-címed.`;
    case 'wrongPassword':
      return $localize`A jelenlegi jelszó nem megfelelő.`;
    case 'invalidToken':
      return $localize`Ez a link érvénytelen vagy lejárt.`;
    case 'taken':
      return $localize`Ez már foglalt.`;
    case 'required':
      return $localize`Kötelező mező.`;
    case 'lowContrast':
      return $localize`Ezen a színen a szöveg nehezen olvasható. Válassz sötétebb vagy világosabb árnyalatot.`;
    case 'mustBeZero':
      return $localize`Ennél a fajtánál a mérték 0%.`;
    case 'beforeValidFrom':
      return $localize`A kezdő dátum utáni nap legyen.`;
    case 'beforeHiredOn':
      return $localize`A belépés napja utáni nap legyen.`;
    case 'beforeStart':
      return $localize`A befejezés nem lehet a kezdés előtt.`;
    case 'onePrimary':
      return $localize`Csak egy elsődleges kapcsolattartó lehet.`;
    case 'mismatch':
      return $localize`A lista időközben megváltozott; frissítsd az oldalt.`;
    case 'notDraft':
      return $localize`Csak tervezet módosítható; a kiküldött ajánlathoz új változatot kell indítani.`;
    case 'isDraft':
      return $localize`Az aktuális változat még tervezet: azt szerkeszd.`;
    case 'accepted':
      return $localize`Elfogadott ajánlat nem módosítható; pótmunka-ajánlatot kell készíteni.`;
    case 'notSent':
      return $localize`Csak kiküldött ajánlatra lehet döntést rögzíteni.`;
    case 'wasSent':
      return $localize`Kiküldött ajánlat nem törölhető, csak visszavonható vagy új változattal felülírható.`;
    case 'noItems':
      return $localize`Legalább egy tételsor kell.`;
    case 'inUse':
      return $localize`Használatban van, ezért nem törölhető. Inaktiváld helyette.`;
    case 'cycle':
      return $localize`Egy kategória nem kerülhet önmaga alá.`;
    case 'future':
      return $localize`Az ár kezdete nem lehet a jövőben.`;
    case 'sellingNoSupplier':
      return $localize`Eladási árhoz nem tartozik szállító.`;
    case 'duplicate':
      return $localize`Ez a sor kétszer szerepel.`;
    case 'vatRateNotValid':
      return $localize`Egy ÁFA-kulcs nem érvényes a kelt napján.`;
    case 'customerMismatch':
      return $localize`A projekt másik ügyfélhez tartozik.`;
    case 'wholeNumber':
      return $localize`Ennél a mértékegységnél egész szám kell.`;
    case 'locked':
      return $localize`Kiküldés után nem módosítható.`;
    case 'notFound':
      return $localize`Nem található; frissítsd az oldalt.`;
    case 'fileType':
      return $localize`Ez a fájltípus nem tölthető fel.`;
    case 'tooLarge':
      return $localize`A fájl túl nagy.`;
    case 'empty':
      return $localize`A fájl üres.`;
    default:
      return error.message;
  }
}

/**
 * Puts the API's field errors on the matching form controls as `{ server: message }`.
 * Returns the errors that matched no control, for showing above the form.
 */
export function applyFieldErrors(form: FormGroup, problem: ProblemDetails | null): string[] {
  const unmatched: string[] = [];
  for (const error of problem?.errors ?? []) {
    const control: AbstractControl | null = form.get(error.field);
    const message = fieldErrorMessage(error);
    if (control) {
      control.setErrors({ ...control.errors, server: message });
      control.markAsTouched();
    } else {
      unmatched.push(message);
    }
  }
  return unmatched;
}

/** A user-facing message for a failed call that has no field errors. */
export function generalErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return $localize`A szerver nem érhető el. Ellenőrizd a kapcsolatot.`;
    if (error.status === 403) return $localize`Nincs jogosultságod ehhez a művelethez.`;
    if (error.status === 409) {
      return problemOf(error)?.type === PROBLEM_TYPES.staleVersion
        ? $localize`Valaki más közben módosította. Töltsd újra, és próbáld meg ismét.`
        : $localize`Ütközés a meglévő adatokkal.`;
    }
    if (error.status === 429) return $localize`Túl sok kérés. Várj egy kicsit, majd próbáld újra.`;
    if (error.status >= 500) return $localize`Váratlan hiba történt. Próbáld újra később.`;
    const firstError = problemOf(error)?.errors?.[0];
    if (firstError) return fieldErrorMessage(firstError);
    const detail = problemOf(error)?.detail;
    if (detail) return detail;
  }
  return $localize`Váratlan hiba történt.`;
}
