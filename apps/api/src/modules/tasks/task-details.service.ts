import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { TaskChecklistItem, TaskComment } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import type { AuthUser } from '../access-control/auth-user.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import type { ChecklistItemDto, TaskCommentDto, UpdateChecklistItemDto } from './tasks.dto.js';
import { TasksService } from './tasks.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

interface ItemRow {
  id: string;
  text: string;
  is_done: boolean;
  done_by: string | null;
  done_by_name: string | null;
  done_at: Date | null;
}

interface CommentRow {
  id: string;
  author_user_id: string | null;
  author_name: string | null;
  body: string;
  created_at: Date;
  edited_at: Date | null;
  deleted_at: Date | null;
}

/**
 * A task's checklist and comments. Access follows the task: whoever sees it may read and
 * comment; changing the checklist needs tasks.manage on it. Only the author edits a
 * comment; the author or a manager of all tasks deletes it (softly).
 */
@Injectable()
export class TaskDetailsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly tasks: TasksService,
    private readonly activity: ActivityLogService,
    private readonly notifications: NotificationsService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async checklist(user: AuthUser, taskId: string): Promise<TaskChecklistItem[]> {
    await this.tasks.get(user, taskId);
    return this.items(taskId);
  }

  @Transactional()
  async addItem(
    user: AuthUser,
    taskId: string,
    dto: ChecklistItemDto,
  ): Promise<TaskChecklistItem[]> {
    await this.tasks.get(user, taskId, 'tasks.manage');
    await this.query(
      `INSERT INTO task_checklist_items (task_id, text, sort_order, created_by)
       VALUES ($1, $2, coalesce((SELECT max(sort_order) + 1 FROM task_checklist_items WHERE task_id = $1), 0), $3)`,
      [taskId, dto.text.trim(), user.id],
    );
    return this.items(taskId);
  }

  @Transactional()
  async updateItem(
    user: AuthUser,
    taskId: string,
    itemId: string,
    dto: UpdateChecklistItemDto,
  ): Promise<TaskChecklistItem[]> {
    await this.tasks.get(user, taskId, 'tasks.manage');
    const [row] = await this.query<{ id: string }[]>(
      `UPDATE task_checklist_items
          SET text = coalesce($3, text),
              is_done = coalesce($4, is_done),
              done_at = CASE WHEN $4::boolean IS NULL THEN done_at
                             WHEN $4 THEN coalesce(done_at, now()) ELSE NULL END,
              done_by = CASE WHEN $4::boolean IS NULL THEN done_by
                             WHEN $4 THEN coalesce(done_by, $5) ELSE NULL END
        WHERE id = $1 AND task_id = $2 RETURNING id`,
      [itemId, taskId, dto.text?.trim() ?? null, dto.isDone ?? null, user.id],
    );
    if (!row) throw new NotFoundException('Checklist item not found.');
    return this.items(taskId);
  }

  @Transactional()
  async removeItem(user: AuthUser, taskId: string, itemId: string): Promise<TaskChecklistItem[]> {
    await this.tasks.get(user, taskId, 'tasks.manage');
    const rows = await this.query<unknown[]>(
      'DELETE FROM task_checklist_items WHERE id = $1 AND task_id = $2 RETURNING id',
      [itemId, taskId],
    );
    if (rows.length === 0) throw new NotFoundException('Checklist item not found.');
    return this.items(taskId);
  }

  async comments(user: AuthUser, taskId: string): Promise<TaskComment[]> {
    await this.tasks.get(user, taskId);
    return this.thread(user, taskId);
  }

  @Transactional()
  async addComment(user: AuthUser, taskId: string, dto: TaskCommentDto): Promise<TaskComment[]> {
    const task = await this.tasks.get(user, taskId);
    await this.query(
      'INSERT INTO task_comments (task_id, author_user_id, body) VALUES ($1, $2, $3)',
      [taskId, user.id, dto.body.trim()],
    );
    await this.activity.record({
      action: 'task.commented',
      entityType: 'task',
      entityId: taskId,
      projectId: task.project?.id ?? null,
      summary: `Hozzászólás: ${task.title}`,
    });
    // The assignees and whoever created the task hear about it.
    const [creator] = await this.query<{ created_by: string | null }[]>(
      'SELECT created_by FROM tasks WHERE id = $1',
      [taskId],
    );
    const note = {
      type: 'task.commented' as const,
      title: `${user.fullName} hozzászólt: ${task.title}`,
      body: dto.body.trim(),
      entityType: 'task' as const,
      entityId: taskId,
      projectId: task.project?.id ?? null,
    };
    await this.notifications.toEmployees(
      task.assignees.map((a) => a.id),
      note,
    );
    await this.notifications.toUsers([creator?.created_by], note);
    return this.thread(user, taskId);
  }

  @Transactional()
  async editComment(
    user: AuthUser,
    taskId: string,
    commentId: string,
    dto: TaskCommentDto,
  ): Promise<TaskComment[]> {
    await this.tasks.get(user, taskId);
    const comment = await this.comment(taskId, commentId);
    if (comment.author_user_id !== user.id) {
      throw new ForbiddenException('Only the author can edit a comment.');
    }
    await this.query('UPDATE task_comments SET body = $2, edited_at = now() WHERE id = $1', [
      commentId,
      dto.body.trim(),
    ]);
    return this.thread(user, taskId);
  }

  @Transactional()
  async deleteComment(user: AuthUser, taskId: string, commentId: string): Promise<TaskComment[]> {
    await this.tasks.get(user, taskId);
    const comment = await this.comment(taskId, commentId);
    if (comment.author_user_id !== user.id && user.permissions['tasks.manage'] !== 'all') {
      throw new ForbiddenException('Only the author or a manager can delete a comment.');
    }
    await this.query('UPDATE task_comments SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [
      commentId,
      user.id,
    ]);
    return this.thread(user, taskId);
  }

  private async comment(taskId: string, commentId: string): Promise<CommentRow> {
    const [row] = await this.query<CommentRow[]>(
      `SELECT id, author_user_id, NULL AS author_name, body, created_at, edited_at, deleted_at
         FROM task_comments WHERE id = $1 AND task_id = $2 AND deleted_at IS NULL FOR UPDATE`,
      [commentId, taskId],
    );
    if (!row) throw new NotFoundException('Comment not found.');
    return row;
  }

  private async items(taskId: string): Promise<TaskChecklistItem[]> {
    const rows = await this.query<ItemRow[]>(
      `SELECT ci.id, ci.text, ci.is_done, ci.done_by, u.full_name AS done_by_name, ci.done_at
         FROM task_checklist_items ci LEFT JOIN users u ON u.id = ci.done_by
        WHERE ci.task_id = $1 ORDER BY ci.sort_order, ci.created_at`,
      [taskId],
    );
    return rows.map((r) => ({
      id: r.id,
      text: r.text,
      isDone: r.is_done,
      doneBy: r.done_by ? { id: r.done_by, fullName: r.done_by_name ?? '' } : null,
      doneAt: r.done_at?.toISOString() ?? null,
    }));
  }

  private async thread(user: AuthUser, taskId: string): Promise<TaskComment[]> {
    const rows = await this.query<CommentRow[]>(
      `SELECT c.id, c.author_user_id, u.full_name AS author_name, c.body, c.created_at, c.edited_at,
              c.deleted_at
         FROM task_comments c LEFT JOIN users u ON u.id = c.author_user_id
        WHERE c.task_id = $1 ORDER BY c.created_at, c.id`,
      [taskId],
    );
    return rows.map((r) => ({
      id: r.id,
      author: r.author_user_id ? { id: r.author_user_id, fullName: r.author_name ?? '' } : null,
      body: r.deleted_at ? '' : r.body,
      createdAt: r.created_at.toISOString(),
      editedAt: r.edited_at?.toISOString() ?? null,
      deleted: r.deleted_at !== null,
      mine: r.author_user_id === user.id,
    }));
  }
}
