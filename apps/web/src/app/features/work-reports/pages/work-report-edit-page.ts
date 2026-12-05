import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import {
  hasPermission,
  type PersonRef,
  type SaveWorkReportRequest,
  type WorkReport,
} from '@buildflow/contracts';
import { catchError, map, of, startWith } from 'rxjs';
import { applyFieldErrors, generalErrorMessage, problemOf } from '../../../core/api/problem';
import { Connectivity } from '../../../core/pwa/connectivity';
import { Outbox, isNetworkError } from '../../../core/pwa/outbox';
import { EmployeeOptions } from '../../../shared/data/employee-options';
import { decimalValidator } from '../../../shared/forms/decimal-validator';
import { decimalToInput, parseDecimalInput } from '../../../shared/format/decimal';
import { PageHeader } from '../../../shared/ui/page-header';
import { selectPermissions, selectUser } from '../../../store/auth/auth.feature';
import { EquipmentApi } from '../../equipment/data-access/equipment.api';
import { ProjectsApi } from '../../projects/data-access/projects.api';
import { ProjectPicker, type ProjectRef } from '../../projects/ui/project-picker';
import { WorkReportsApi } from '../data-access/work-reports.api';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const entryGroup = (employeeId = '') =>
  new FormGroup({
    employeeId: new FormControl(employeeId, { nonNullable: true, validators: Validators.required }),
    startTime: new FormControl('', { nonNullable: true, validators: Validators.pattern(TIME) }),
    endTime: new FormControl('', { nonNullable: true, validators: Validators.pattern(TIME) }),
    breakMinutes: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.min(0), Validators.max(600)],
    }),
    hours: new FormControl('', {
      nonNullable: true,
      validators: decimalValidator(2, { positive: true }),
    }),
    description: new FormControl('', { nonNullable: true, validators: Validators.maxLength(2000) }),
  });

const equipmentGroup = () =>
  new FormGroup({
    equipmentId: new FormControl('', { nonNullable: true, validators: Validators.required }),
    usageHours: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(2, { positive: true })],
    }),
  });

const materialGroup = () =>
  new FormGroup({
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
    quantity: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, decimalValidator(4, { positive: true })],
    }),
    unitCode: new FormControl('db', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(20)],
    }),
  });

type EntryGroup = ReturnType<typeof entryGroup>;

const minutesOf = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Hours between two times less the break, to two decimals (display and comparison only). */
const fromTimes = (start: string, end: string, breakMinutes: number): number =>
  Math.round(((minutesOf(end) - minutesOf(start) - breakMinutes) / 60) * 100) / 100;
const localToday = (): string => new Date().toLocaleDateString('sv-SE');

/**
 * Munkalap rögzítése: a day's hours per person, the equipment used and, for information,
 * the materials used. Works on a phone: one card per person, times or plain hours.
 */
@Component({
  selector: 'bf-work-report-edit-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    PageHeader,
    ProjectPicker,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a mat-button [routerLink]="id ? ['/work-reports', id] : '/work-reports'" class="back">
      <mat-icon svgIcon="arrow_back" />
      <ng-container i18n>Munkalapok</ng-container>
    </a>
    <bf-page-header [title]="id ? editTitle : newTitle" [subtitle]="loaded()?.reportNo ?? ''" />
    @if (loading()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (loaded()?.rejectionReason; as reason) {
      <p class="alert" role="alert"><ng-container i18n>Visszaküldve:</ng-container> {{ reason }}</p>
    }
    @if (ownOnly() && !me()?.employeeId) {
      <p class="alert" role="alert" i18n>
        A fiókod nincs munkatárshoz kapcsolva, ezért nem rögzíthetsz munkaórát. Szólj az irodának.
      </p>
    }
    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    <form [formGroup]="form" (ngSubmit)="save(false)" novalidate>
      <section class="card">
        <h2 i18n>Hol és mikor</h2>
        <div class="row">
          <bf-project-picker class="grow" [control]="form.controls.project" />
          <mat-form-field class="date">
            <mat-label i18n>Nap</mat-label>
            <input matInput type="date" formControlName="reportDate" />
            @if (form.controls.reportDate.invalid) {
              <mat-error i18n>Kötelező.</mat-error>
            }
          </mat-form-field>
        </div>
        @if ((phases.value() ?? []).length > 0) {
          <mat-form-field class="full">
            <mat-label i18n>Szakasz</mat-label>
            <mat-select formControlName="phaseId">
              <mat-option value="" i18n>Nincs megadva</mat-option>
              @for (p of phases.value(); track p.id) {
                <mat-option [value]="p.id">{{ p.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        }
        <mat-form-field class="full">
          <mat-label i18n>Elvégzett munka</mat-label>
          <textarea matInput rows="3" formControlName="description"></textarea>
        </mat-form-field>
      </section>

      <section class="card">
        <h2>
          <ng-container i18n>Munkaórák</ng-container>
          @if (!ownOnly()) {
            <button mat-button type="button" (click)="addEntry()" i18n>+ Személy</button>
          }
        </h2>
        @for (g of form.controls.entries.controls; track g; let i = $index) {
          <div class="line" [formGroup]="g">
            <div class="row">
              <mat-form-field class="grow">
                <mat-label i18n>Munkatárs</mat-label>
                <mat-select formControlName="employeeId">
                  @for (e of people(); track e.id) {
                    <mat-option [value]="e.id">{{ e.fullName }}</mat-option>
                  }
                </mat-select>
                @if (g.controls.employeeId.hasError('server')) {
                  <mat-error>{{ g.controls.employeeId.getError('server') }}</mat-error>
                } @else if (g.controls.employeeId.invalid) {
                  <mat-error i18n>Kötelező.</mat-error>
                }
              </mat-form-field>
              @if (form.controls.entries.length > 1) {
                <button
                  mat-icon-button
                  type="button"
                  (click)="form.controls.entries.removeAt(i)"
                  i18n-aria-label
                  aria-label="Sor törlése"
                >
                  <mat-icon svgIcon="delete" />
                </button>
              }
            </div>
            <div class="row times">
              <mat-form-field>
                <mat-label i18n>Kezdés</mat-label>
                <input matInput type="time" formControlName="startTime" />
              </mat-form-field>
              <mat-form-field>
                <mat-label i18n>Befejezés</mat-label>
                <input matInput type="time" formControlName="endTime" />
                @if (g.controls.endTime.hasError('server')) {
                  <mat-error>{{ g.controls.endTime.getError('server') }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field>
                <mat-label i18n>Szünet (perc)</mat-label>
                <input matInput type="number" min="0" formControlName="breakMinutes" />
              </mat-form-field>
              <mat-form-field>
                <mat-label i18n>Óra</mat-label>
                <input
                  matInput
                  inputmode="decimal"
                  formControlName="hours"
                  [placeholder]="computedHours(g)"
                />
                @if (!g.controls.hours.value && computedHours(g)) {
                  <mat-hint i18n>{{ computedHours(g) }} óra az időpontokból</mat-hint>
                }
                @if (g.controls.hours.hasError('server')) {
                  <mat-error>{{ g.controls.hours.getError('server') }}</mat-error>
                } @else if (g.controls.hours.invalid) {
                  <mat-error i18n>Pl. 7,5</mat-error>
                }
              </mat-form-field>
            </div>
            <mat-form-field class="full">
              <mat-label i18n>Megjegyzés</mat-label>
              <input matInput formControlName="description" />
            </mat-form-field>
          </div>
        }
      </section>

      <section class="card">
        <h2>
          <ng-container i18n>Használt gépek</ng-container>
          <button mat-button type="button" (click)="addEquipment()" i18n>+ Gép</button>
        </h2>
        @for (g of form.controls.equipment.controls; track g; let i = $index) {
          <div class="row" [formGroup]="g">
            <mat-form-field class="grow">
              <mat-label i18n>Eszköz</mat-label>
              <mat-select formControlName="equipmentId">
                @for (e of equipmentOptions(); track e.id) {
                  <mat-option [value]="e.id">{{ e.internalCode }} · {{ e.name }}</mat-option>
                }
              </mat-select>
              @if (g.controls.equipmentId.invalid) {
                <mat-error i18n>Kötelező.</mat-error>
              }
            </mat-form-field>
            <mat-form-field class="qty">
              <mat-label i18n>Üzemóra</mat-label>
              <input matInput inputmode="decimal" formControlName="usageHours" />
              @if (g.controls.usageHours.invalid) {
                <mat-error i18n>Pl. 2,5</mat-error>
              }
            </mat-form-field>
            <button
              mat-icon-button
              type="button"
              (click)="form.controls.equipment.removeAt(i)"
              i18n-aria-label
              aria-label="Sor törlése"
            >
              <mat-icon svgIcon="delete" />
            </button>
          </div>
        } @empty {
          <p class="empty" i18n>Nem használtatok gépet.</p>
        }
      </section>

      <section class="card">
        <h2>
          <ng-container i18n>Felhasznált anyagok</ng-container>
          <button mat-button type="button" (click)="addMaterial()" i18n>+ Anyag</button>
        </h2>
        <p class="note" i18n>
          Csak tájékoztató: az anyag a raktári kiadáskor kerül a projekt költségei közé.
        </p>
        @for (g of form.controls.materials.controls; track g; let i = $index) {
          <div class="row" [formGroup]="g">
            <mat-form-field class="grow">
              <mat-label i18n>Anyag</mat-label>
              <input matInput formControlName="description" />
              @if (g.controls.description.invalid) {
                <mat-error i18n>Kötelező.</mat-error>
              }
            </mat-form-field>
            <mat-form-field class="qty">
              <mat-label i18n>Mennyiség</mat-label>
              <input matInput inputmode="decimal" formControlName="quantity" />
              @if (g.controls.quantity.invalid) {
                <mat-error i18n>Pl. 3</mat-error>
              }
            </mat-form-field>
            <mat-form-field class="unit">
              <mat-label i18n>Egység</mat-label>
              <input matInput formControlName="unitCode" />
            </mat-form-field>
            <button
              mat-icon-button
              type="button"
              (click)="form.controls.materials.removeAt(i)"
              i18n-aria-label
              aria-label="Sor törlése"
            >
              <mat-icon svgIcon="delete" />
            </button>
          </div>
        }
      </section>

      <div class="actions">
        <a mat-button [routerLink]="id ? ['/work-reports', id] : '/work-reports'" i18n>Mégse</a>
        <button mat-stroked-button type="submit" [disabled]="saving()" i18n>Mentés</button>
        <button mat-flat-button type="button" [disabled]="saving()" (click)="save(true)">
          <mat-icon svgIcon="send" />
          <ng-container i18n>Beküldés jóváhagyásra</ng-container>
        </button>
      </div>
    </form>
  `,
  styleUrl: '../../../shared/ui/detail-page.scss',
  styles: `
    form {
      max-width: 880px;
    }
    mat-form-field,
    bf-project-picker {
      margin-bottom: 12px;
    }
    .row {
      display: flex;
      column-gap: 12px;
      align-items: flex-start;
      flex-wrap: wrap;
    }
    .grow {
      flex: 1 1 240px;
      min-width: 0;
    }
    .date {
      width: 170px;
    }
    .full {
      width: 100%;
    }
    .qty {
      width: 120px;
    }
    .unit {
      width: 90px;
    }
    .times mat-form-field {
      flex: 1 1 120px;
      min-width: 110px;
    }
    .line {
      padding: 12px 0 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .line:first-of-type {
      border-top: none;
      padding-top: 0;
    }
    .note,
    .empty {
      margin: 0 0 8px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 32px;
    }
    .alert {
      max-width: 880px;
    }
  `,
})
export class WorkReportEditPage {
  private readonly api = inject(WorkReportsApi);
  private readonly projectsApi = inject(ProjectsApi);
  private readonly equipmentApi = inject(EquipmentApi);
  private readonly employeeOptions = inject(EmployeeOptions);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly outbox = inject(Outbox);
  private readonly connectivity = inject(Connectivity);
  private readonly store = inject(Store);
  private readonly grants = this.store.selectSignal(selectPermissions);
  protected readonly me = this.store.selectSignal(selectUser);
  private readonly route = inject(ActivatedRoute);
  protected readonly id = this.route.snapshot.paramMap.get('id');
  /** An offline draft reopened from the sync screen (`?draft=<clientRef>`). */
  private readonly draftRef = this.route.snapshot.queryParamMap.get('draft');
  protected readonly newTitle = $localize`Új munkalap`;
  protected readonly editTitle = $localize`Munkalap szerkesztése`;

  protected readonly form = new FormGroup({
    project: new FormControl<ProjectRef | null>(null, Validators.required),
    phaseId: new FormControl('', { nonNullable: true }),
    reportDate: new FormControl(localToday(), {
      nonNullable: true,
      validators: Validators.required,
    }),
    description: new FormControl('', { nonNullable: true, validators: Validators.maxLength(5000) }),
    entries: new FormArray<EntryGroup>([]),
    equipment: new FormArray<ReturnType<typeof equipmentGroup>>([]),
    materials: new FormArray<ReturnType<typeof materialGroup>>([]),
  });

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loaded = signal<WorkReport | null>(null);
  protected readonly loading = signal(false);
  /** Unique per new report, so a repeated save after a lost response creates no duplicate. */
  private readonly clientRef = this.draftRef ?? crypto.randomUUID();

  protected readonly ownOnly = computed(() => this.grants()['work-reports.create'] !== 'all');
  private readonly allEmployees = toSignal(
    this.employeeOptions.active().pipe(catchError(() => of([] as PersonRef[]))),
    { initialValue: [] as PersonRef[] },
  );
  protected readonly people = computed<PersonRef[]>(() => {
    const me = this.me();
    const own: PersonRef[] = me?.employeeId ? [{ id: me.employeeId, fullName: me.fullName }] : [];
    if (this.ownOnly() || !hasPermission(this.grants(), 'employees.read')) {
      // Keep people already on a loaded report selectable.
      const fromReport = (this.loaded()?.entries ?? []).map((e) => e.employee);
      return uniqueById([...own, ...fromReport]);
    }
    return uniqueById([...this.allEmployees(), ...own]);
  });
  protected readonly equipmentOptions = toSignal(
    this.equipmentApi.list({ page: 1, pageSize: 100, filters: {} }).pipe(
      map((r) => r.data.filter((e) => e.status !== 'retired' && e.status !== 'lost')),
      catchError(() => of([])),
    ),
    { initialValue: [] },
  );

  private readonly projectId = toSignal(
    this.form.controls.project.valueChanges.pipe(
      startWith(this.form.controls.project.value),
      map((p) => p?.id ?? null),
    ),
  );
  protected readonly phases = rxResource({
    params: () => this.projectId() ?? undefined,
    stream: ({ params }) => this.projectsApi.phases(params).pipe(catchError(() => of([]))),
  });

  constructor() {
    if (this.id) {
      this.loading.set(true);
      this.api.get(this.id).subscribe({
        next: (r) => {
          this.loaded.set(r);
          this.fill(r);
          this.loading.set(false);
        },
        error: (e: unknown) => {
          this.loading.set(false);
          this.error.set(generalErrorMessage(e));
        },
      });
    } else if (this.draftRef) {
      const draft = this.outbox.get(this.draftRef);
      if (draft) this.fillDraft(draft.body as unknown as SaveWorkReportRequest, draft.meta);
      else this.form.controls.entries.push(entryGroup(this.me()?.employeeId ?? ''));
      if (draft?.lastError) this.error.set(draft.lastError);
    } else {
      this.form.controls.entries.push(entryGroup(this.me()?.employeeId ?? ''));
    }
    // A different project has different phases.
    this.form.controls.project.valueChanges.subscribe(() => {
      if (!this.loading()) this.form.controls.phaseId.setValue('');
    });
  }

  protected addEntry(): void {
    this.form.controls.entries.push(entryGroup());
  }

  protected addEquipment(): void {
    this.form.controls.equipment.push(equipmentGroup());
  }

  protected addMaterial(): void {
    this.form.controls.materials.push(materialGroup());
  }

  /** Hours from the times less the break, for display only; the server computes the real value. */
  protected computedHours(g: EntryGroup): string {
    const { startTime, endTime, breakMinutes } = g.getRawValue();
    if (!TIME.test(startTime) || !TIME.test(endTime)) return '';
    const hours = fromTimes(startTime, endTime, breakMinutes || 0);
    return hours > 0 ? hours.toLocaleString('hu-HU') : '';
  }

  protected save(submit: boolean): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const body: SaveWorkReportRequest = {
      projectId: v.project!.id,
      phaseId: v.phaseId || null,
      reportDate: v.reportDate,
      description: v.description.trim() || null,
      entries: v.entries.map((e) => ({
        employeeId: e.employeeId,
        startTime: e.startTime || null,
        endTime: e.endTime || null,
        breakMinutes: Number(e.breakMinutes) || 0,
        hours: e.hours.trim() ? parseDecimalInput(e.hours, 2) : null,
        description: e.description.trim() || null,
      })),
      equipment: v.equipment.map((q) => ({
        equipmentId: q.equipmentId,
        usageHours: parseDecimalInput(q.usageHours, 2) ?? q.usageHours,
      })),
      materials: v.materials.map((m) => ({
        description: m.description.trim(),
        quantity: parseDecimalInput(m.quantity, 4) ?? m.quantity,
        unitCode: m.unitCode.trim(),
      })),
      submit,
      ...(this.id ? { version: this.loaded()?.version } : { clientRef: this.clientRef }),
    };
    // A new report without a connection waits on the device (only new ones: an edit needs
    // the current version from the server).
    if (!this.id && !this.connectivity.online()) {
      void this.keepOffline(body, v.project!);
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api.save(this.id, body).subscribe({
      next: (r) => {
        if (this.draftRef) void this.outbox.remove(this.draftRef);
        void this.router.navigate(['/work-reports', r.id]);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (!this.id && isNetworkError(e)) {
          void this.keepOffline(body, v.project!);
          return;
        }
        const problem = problemOf(e);
        const unmatched = applyFieldErrors(this.form, problem);
        if (unmatched.length > 0) this.error.set(unmatched.join(' '));
        else if (!problem?.errors?.length)
          this.error.set(problem?.detail ?? generalErrorMessage(e));
      },
    });
  }

  private async keepOffline(body: SaveWorkReportRequest, project: ProjectRef): Promise<void> {
    // The outbox adds the client id when it sends.
    const rest: Partial<SaveWorkReportRequest> = { ...body };
    delete rest.clientRef;
    await this.outbox.add({
      clientRef: this.clientRef,
      kind: 'work-report',
      label: $localize`Munkalap · ${project.projectNo}:project: · ${body.reportDate}:date:`,
      path: 'work-reports',
      body: rest as Record<string, unknown>,
      meta: { project },
    });
    this.snackBar.open(
      $localize`Nincs kapcsolat: a munkalap a készüléken vár, és automatikusan elküldjük.`,
      $localize`Rendben`,
      { duration: 8000 },
    );
    void this.router.navigate(['/sync']);
  }

  /** Refills the form from a draft saved offline. */
  private fillDraft(body: SaveWorkReportRequest, meta?: Record<string, unknown>): void {
    this.loading.set(true);
    this.form.patchValue({
      project: (meta?.['project'] as ProjectRef | undefined) ?? null,
      phaseId: body.phaseId ?? '',
      reportDate: body.reportDate,
      description: body.description ?? '',
    });
    for (const e of body.entries ?? []) {
      const g = entryGroup(e.employeeId);
      g.patchValue({
        startTime: e.startTime ?? '',
        endTime: e.endTime ?? '',
        breakMinutes: e.breakMinutes ?? 0,
        hours: e.hours ? decimalToInput(e.hours) : '',
        description: e.description ?? '',
      });
      this.form.controls.entries.push(g);
    }
    for (const q of body.equipment ?? []) {
      const g = equipmentGroup();
      g.setValue({ equipmentId: q.equipmentId, usageHours: decimalToInput(q.usageHours) });
      this.form.controls.equipment.push(g);
    }
    for (const m of body.materials ?? []) {
      const g = materialGroup();
      g.setValue({
        description: m.description,
        quantity: decimalToInput(m.quantity),
        unitCode: m.unitCode,
      });
      this.form.controls.materials.push(g);
    }
    this.loading.set(false);
  }

  private fill(r: WorkReport): void {
    this.form.patchValue({
      project: r.project,
      phaseId: r.phase?.id ?? '',
      reportDate: r.reportDate,
      description: r.description ?? '',
    });
    for (const e of r.entries) {
      const g = entryGroup(e.employee.id);
      g.patchValue({
        startTime: e.startTime ?? '',
        endTime: e.endTime ?? '',
        breakMinutes: e.breakMinutes,
        // Hours that only restate the times stay empty, so editing the times updates them.
        hours:
          e.startTime &&
          e.endTime &&
          fromTimes(e.startTime, e.endTime, e.breakMinutes) === Number(e.hours)
            ? ''
            : decimalToInput(e.hours),
        description: e.description ?? '',
      });
      this.form.controls.entries.push(g);
    }
    for (const q of r.equipment) {
      const g = equipmentGroup();
      g.setValue({ equipmentId: q.equipment.id, usageHours: decimalToInput(q.usageHours) });
      this.form.controls.equipment.push(g);
    }
    for (const m of r.materials) {
      const g = materialGroup();
      g.setValue({
        description: m.description,
        quantity: decimalToInput(m.quantity),
        unitCode: m.unitCode,
      });
      this.form.controls.materials.push(g);
    }
  }
}

function uniqueById(people: PersonRef[]): PersonRef[] {
  const seen = new Set<string>();
  return people.filter((p) => !seen.has(p.id) && seen.add(p.id));
}
