import type { PersonRef, Priority } from './projects.js';

export const TASK_STATUSES = ['todo', 'in_progress', 'review', 'completed', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Statuses that count as open work. */
export const OPEN_TASK_STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'review'];

export interface Task {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  project: { id: string; projectNo: string; name: string } | null;
  phase: { id: string; name: string } | null;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  assignees: PersonRef[];
  /** Board order within a status column. */
  boardRank: string;
  checklist: { done: number; total: number };
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** Moves a task on the board: to a status column, between two cards (either may be absent). */
export interface MoveTaskRequest {
  status: TaskStatus;
  /** The card that will be above it. */
  afterId?: string | null;
  /** The card that will be below it. */
  beforeId?: string | null;
  version: number;
}

export interface TaskChecklistItem {
  id: string;
  text: string;
  isDone: boolean;
  doneBy: { id: string; fullName: string } | null;
  doneAt: string | null;
}

export interface AddChecklistItemRequest {
  text: string;
}

export interface UpdateChecklistItemRequest {
  text?: string;
  isDone?: boolean;
}

export interface TaskComment {
  id: string;
  author: { id: string; fullName: string } | null;
  /** Empty when deleted. */
  body: string;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  /** The current user wrote it (and may edit it). */
  mine: boolean;
}

export interface SaveTaskCommentRequest {
  body: string;
}

export interface CreateTaskRequest {
  title: string;
  description?: string | null;
  projectId?: string | null;
  phaseId?: string | null;
  status?: TaskStatus;
  priority?: Priority;
  startDate?: string | null;
  dueDate?: string | null;
  assigneeIds?: string[];
}

export type UpdateTaskRequest = Partial<CreateTaskRequest> & { version: number };
