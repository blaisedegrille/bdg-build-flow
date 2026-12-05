import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import type { Task } from '@buildflow/contracts';
import { PRIORITY_LABELS, TASK_STATUS_LABELS } from '../../../shared/ui/labels';

const today = (): string => new Date().toISOString().slice(0, 10);

/** Compact task rows: tick to complete, click to open. */
@Component({
  selector: 'bf-task-list',
  imports: [DatePipe, MatCheckboxModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (task of tasks(); track task.id) {
        <li [class.done]="task.status === 'completed' || task.status === 'cancelled'">
          <mat-checkbox
            [checked]="task.status === 'completed'"
            [disabled]="!canManage() || task.status === 'cancelled'"
            (change)="tick.emit({ task, done: $event.checked })"
            i18n-aria-label
            aria-label="Kész"
          />
          <button type="button" class="main" (click)="open.emit(task)">
            <span class="title">{{ task.title }}</span>
            <span class="meta">
              <span class="status s-{{ task.status }}">{{ statusLabels[task.status] }}</span>
              @if (task.priority === 'high' || task.priority === 'urgent') {
                <span class="priority" [class.urgent]="task.priority === 'urgent'">{{
                  priorityLabels[task.priority]
                }}</span>
              }
              @if (showProject() && task.project) {
                <span>{{ task.project.projectNo }} · {{ task.project.name }}</span>
              }
              @if (task.phase) {
                <span>{{ task.phase.name }}</span>
              }
              @if (task.assignees.length > 0) {
                <span>{{ names(task) }}</span>
              }
            </span>
          </button>
          @if (task.dueDate) {
            <time [class.overdue]="isOverdue(task)" [attr.datetime]="task.dueDate">
              {{ task.dueDate | date: 'MMM d.' }}
            </time>
          }
        </li>
      } @empty {
        <li class="empty">{{ emptyText() }}</li>
      }
    </ul>
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 4px 8px;
      padding: 4px 8px 4px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    li:last-child {
      border-bottom: 0;
    }
    li.empty {
      padding: 24px 16px;
      justify-content: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .main {
      flex: 1;
      min-width: 0;
      padding: 8px 0;
      border: 0;
      background: none;
      color: inherit;
      text-align: left;
      font: inherit;
      cursor: pointer;
    }
    .main:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      border-radius: 4px;
    }
    .title {
      display: block;
      overflow-wrap: anywhere;
    }
    .done .title {
      text-decoration: line-through;
      color: var(--mat-sys-on-surface-variant);
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: 2px 10px;
      margin-top: 2px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .status.s-in_progress {
      color: var(--mat-sys-primary);
    }
    .status.s-review {
      color: var(--mat-sys-tertiary);
    }
    .priority {
      color: var(--mat-sys-tertiary);
      font-weight: 600;
    }
    .priority.urgent,
    time.overdue {
      color: var(--mat-sys-error);
      font-weight: 600;
    }
    time {
      flex: none;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      white-space: nowrap;
    }
  `,
})
export class TaskList {
  readonly tasks = input.required<Task[]>();
  readonly canManage = input(false);
  readonly showProject = input(true);
  readonly emptyText = input($localize`Nincs feladat.`);
  readonly open = output<Task>();
  readonly tick = output<{ task: Task; done: boolean }>();
  protected readonly statusLabels = TASK_STATUS_LABELS;
  protected readonly priorityLabels = PRIORITY_LABELS;

  protected isOverdue(task: Task): boolean {
    return (
      !!task.dueDate &&
      task.dueDate < today() &&
      task.status !== 'completed' &&
      task.status !== 'cancelled'
    );
  }

  protected names(task: Task): string {
    return task.assignees.map((a) => a.fullName).join(', ');
  }
}
