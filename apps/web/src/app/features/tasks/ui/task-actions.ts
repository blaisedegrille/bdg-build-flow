import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { Task } from '@buildflow/contracts';
import { type Observable, map } from 'rxjs';
import { generalErrorMessage } from '../../../core/api/problem';
import { TasksApi } from '../data-access/tasks.api';
import { TaskDialog, type TaskDialogData } from './task-dialog';

/** Opening and completing tasks, shared by every page that lists them. */
@Injectable({ providedIn: 'root' })
export class TaskActions {
  private readonly dialog = inject(MatDialog);
  private readonly api = inject(TasksApi);
  private readonly snackBar = inject(MatSnackBar);

  /**
   * Opens the editor; emits true when something may have changed (an existing task's
   * checklist and comments are saved at once, even if the form is cancelled).
   */
  edit(data: TaskDialogData): Observable<boolean> {
    return this.dialog
      .open<TaskDialog, TaskDialogData, Task>(TaskDialog, {
        data,
        width: data.task ? '720px' : '640px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .pipe(map((saved) => !!saved || !!data.task));
  }

  /** Ticks a task done or reopens it; calls `done` after success. */
  toggle(task: Task, complete: boolean, done: () => void): void {
    this.api
      .update(task.id, { version: task.version, status: complete ? 'completed' : 'todo' })
      .subscribe({
        next: () => done(),
        error: (error: unknown) => {
          this.snackBar.open(generalErrorMessage(error), $localize`Bezárás`, { duration: 8000 });
          done();
        },
      });
  }
}
