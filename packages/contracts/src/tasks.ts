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
  createdAt: string;
  updatedAt: string;
  version: number;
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
