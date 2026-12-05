import { CdkDrag, CdkDropList, CdkDropListGroup, type CdkDragDrop } from '@angular/cdk/drag-drop';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, linkedSignal, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import type { Priority, Task, TaskStatus } from '@buildflow/contracts';
import { PRIORITY_LABELS, TASK_STATUS_LABELS } from '../../../shared/ui/labels';

/** The board's columns; cancelled tasks stay off the board. */
export const BOARD_STATUSES = ['todo', 'in_progress', 'review', 'completed'] as const;
type BoardStatus = (typeof BOARD_STATUSES)[number];

export interface TaskMove {
  task: Task;
  status: TaskStatus;
  afterId: string | null;
  beforeId: string | null;
}

const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

/** Kanban board: a column per status; drag a card to reorder it or change its status. */
@Component({
  selector: 'bf-task-board',
  imports: [CdkDropListGroup, CdkDropList, CdkDrag, DatePipe, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="board" cdkDropListGroup>
      @for (s of statuses; track s) {
        <section class="column">
          <h2>
            {{ statusLabels[s] }}
            <span class="count">{{ columns()[s].length }}</span>
          </h2>
          <div
            class="cards"
            cdkDropList
            [cdkDropListData]="s"
            [cdkDropListDisabled]="!canManage()"
            (cdkDropListDropped)="drop($event, s)"
          >
            @for (t of columns()[s]; track t.id) {
              <div
                class="card"
                cdkDrag
                [cdkDragData]="t"
                tabindex="0"
                role="button"
                (click)="open.emit(t)"
                (keydown.enter)="open.emit(t)"
              >
                <div class="title" [class.done]="t.status === 'completed'">{{ t.title }}</div>
                @if (t.project) {
                  <div class="secondary">{{ t.project.projectNo }} · {{ t.project.name }}</div>
                }
                <div class="meta">
                  @if (t.priority === 'high' || t.priority === 'urgent') {
                    <span class="prio" [class.urgent]="t.priority === 'urgent'">{{
                      priorityName(t.priority)
                    }}</span>
                  }
                  @if (t.dueDate) {
                    <span class="tag" [class.overdue]="overdue(t)">
                      <mat-icon svgIcon="event" />{{ t.dueDate | date: 'MM. dd.' }}
                    </span>
                  }
                  @if (t.checklist.total > 0) {
                    <span class="tag" [class.complete]="t.checklist.done === t.checklist.total">
                      <mat-icon svgIcon="checklist" />{{ t.checklist.done }}/{{ t.checklist.total }}
                    </span>
                  }
                  @if (t.commentCount > 0) {
                    <span class="tag"><mat-icon svgIcon="chat_bubble" />{{ t.commentCount }}</span>
                  }
                  <span class="spacer"></span>
                  @for (a of t.assignees; track a.id) {
                    <span class="avatar" [title]="a.fullName">{{ initialsOf(a.fullName) }}</span>
                  }
                </div>
              </div>
            } @empty {
              <p class="empty" i18n>Nincs feladat.</p>
            }
          </div>
        </section>
      }
    </div>
  `,
  styles: `
    .board {
      display: grid;
      grid-template-columns: repeat(4, minmax(210px, 1fr));
      gap: 12px;
      overflow-x: auto;
      padding-bottom: 8px;
    }
    .column {
      background: var(--mat-sys-surface-container-low);
      border-radius: 12px;
      padding: 8px;
      min-width: 0;
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 4px 6px 8px;
      font: var(--mat-sys-title-small);
    }
    .count {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
    }
    .cards {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-height: 64px;
    }
    .card {
      background: var(--mat-sys-surface);
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      padding: 10px 12px;
      cursor: pointer;
    }
    .card:hover,
    .card:focus-visible {
      border-color: var(--mat-sys-primary);
    }
    .title {
      font: var(--mat-sys-body-medium);
      font-weight: 500;
    }
    .title.done {
      text-decoration: line-through;
      opacity: 0.7;
    }
    .secondary,
    .empty {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .empty {
      margin: 8px 6px;
    }
    .meta {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 10px;
      margin-top: 8px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .tag {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }
    .tag mat-icon {
      width: 16px;
      height: 16px;
    }
    .overdue {
      color: var(--mat-sys-error);
    }
    .complete {
      color: #2e7d32;
    }
    .prio {
      padding: 0 6px;
      border-radius: 999px;
      background: #fff3e0;
      color: #e65100;
    }
    .prio.urgent {
      background: #ffebee;
      color: #c62828;
    }
    .spacer {
      flex: 1;
    }
    .avatar {
      display: inline-grid;
      place-items: center;
      width: 22px;
      height: 22px;
      border-radius: 999px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font-size: 10px;
    }
    .cdk-drag-preview {
      box-shadow: var(--mat-sys-level3);
    }
    .cdk-drag-placeholder {
      opacity: 0.3;
    }
    .cdk-drag-animating,
    .cards.cdk-drop-list-dragging .card:not(.cdk-drag-placeholder) {
      transition: transform 200ms cubic-bezier(0, 0, 0.2, 1);
    }
  `,
})
export class TaskBoard {
  readonly tasks = input.required<Task[]>();
  readonly canManage = input(false);
  readonly open = output<Task>();
  readonly move = output<TaskMove>();

  protected readonly statuses = BOARD_STATUSES;
  protected readonly statusLabels = TASK_STATUS_LABELS;
  private readonly today = new Date().toLocaleDateString('sv-SE');

  /** Cards by column in board order; updated at once on a drop, reset when tasks reload. */
  protected readonly columns = linkedSignal(() => {
    const columns: Record<BoardStatus, Task[]> = {
      todo: [],
      in_progress: [],
      review: [],
      completed: [],
    };
    const sorted = [...this.tasks()].sort((a, b) =>
      a.boardRank < b.boardRank ? -1 : a.boardRank > b.boardRank ? 1 : 0,
    );
    for (const t of sorted) {
      if (t.status in columns) columns[t.status as BoardStatus].push(t);
    }
    return columns;
  });

  protected drop(event: CdkDragDrop<BoardStatus, BoardStatus, Task>, status: BoardStatus): void {
    const from = event.previousContainer.data;
    if (from === status && event.previousIndex === event.currentIndex) return;
    const columns = { ...this.columns() };
    const source = [...columns[from]];
    const [task] = source.splice(event.previousIndex, 1);
    if (!task) return;
    columns[from] = source;
    const target = from === status ? source : [...columns[status]];
    target.splice(event.currentIndex, 0, { ...task, status });
    columns[status] = target;
    this.columns.set(columns);
    this.move.emit({
      task,
      status,
      afterId: target[event.currentIndex - 1]?.id ?? null,
      beforeId: target[event.currentIndex + 1]?.id ?? null,
    });
  }

  protected overdue(t: Task): boolean {
    return t.status !== 'completed' && !!t.dueDate && t.dueDate < this.today;
  }

  protected priorityName(p: Priority): string {
    return PRIORITY_LABELS[p];
  }

  protected initialsOf(name: string): string {
    return initials(name);
  }
}
