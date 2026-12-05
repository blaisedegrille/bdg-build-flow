import { ForbiddenException, Global, Injectable, Module, NotFoundException } from '@nestjs/common';
import type { Note } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { StaleVersionProblem } from '../../common/errors/problem.exception.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';

export type NoteEntity = 'project' | 'customer';

export class CreateNoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(10_000)
  body!: string;

  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;
}

export class UpdateNoteDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(10_000)
  body?: string;

  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;
}

interface NoteRow {
  id: string;
  body: string;
  is_pinned: boolean;
  author_id: string | null;
  author_name: string | null;
  created_at: Date;
  updated_at: Date;
  version: number;
}

const toNote = (r: NoteRow): Note => ({
  id: r.id,
  body: r.body,
  isPinned: r.is_pinned,
  author: r.author_id ? { id: r.author_id, fullName: r.author_name ?? '' } : null,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  version: r.version,
});

const SELECT = `
  SELECT n.id, n.body, n.is_pinned, n.created_at, n.updated_at, n.version,
         u.id AS author_id, u.full_name AS author_name
    FROM notes n
    LEFT JOIN users u ON u.id = n.created_by`;

/**
 * Notes on projects and customers. Callers check access to the parent record first;
 * this service only checks that a note is changed by its author or a `canModerate` user.
 */
@Injectable()
export class NotesService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  async list(entityType: NoteEntity, entityId: string): Promise<Note[]> {
    const rows = await this.txHost.tx.query<NoteRow[]>(
      `${SELECT} WHERE n.entity_type = $1 AND n.entity_id = $2 ORDER BY n.is_pinned DESC, n.created_at DESC`,
      [entityType, entityId],
    );
    return rows.map(toNote);
  }

  @Transactional()
  async create(entityType: NoteEntity, entityId: string, dto: CreateNoteDto): Promise<Note> {
    const userId = this.context.userId;
    const [row] = await this.txHost.tx.query<{ id: string }[]>(
      `INSERT INTO notes (entity_type, entity_id, body, is_pinned, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`,
      [entityType, entityId, dto.body.trim(), dto.isPinned ?? false, userId],
    );
    await this.activity.record({
      action: 'note.created',
      entityType,
      entityId,
      projectId: entityType === 'project' ? entityId : null,
      summary: `Jegyzet: ${dto.body.trim().slice(0, 80)}`,
    });
    return this.get(entityType, entityId, row!.id);
  }

  @Transactional()
  async update(
    entityType: NoteEntity,
    entityId: string,
    noteId: string,
    dto: UpdateNoteDto,
    canModerate: boolean,
  ): Promise<Note> {
    const current = await this.lockOwned(entityType, entityId, noteId, canModerate);
    if (current.version !== dto.version) throw new StaleVersionProblem();
    await this.txHost.tx.query(
      `UPDATE notes SET body = COALESCE($1, body), is_pinned = COALESCE($2, is_pinned),
              updated_by = $3, version = version + 1
        WHERE id = $4`,
      [dto.body?.trim() ?? null, dto.isPinned ?? null, this.context.userId, noteId],
    );
    return this.get(entityType, entityId, noteId);
  }

  @Transactional()
  async remove(
    entityType: NoteEntity,
    entityId: string,
    noteId: string,
    canModerate: boolean,
  ): Promise<void> {
    const current = await this.lockOwned(entityType, entityId, noteId, canModerate);
    await this.txHost.tx.query('DELETE FROM notes WHERE id = $1', [noteId]);
    await this.activity.record({
      action: 'note.deleted',
      entityType,
      entityId,
      projectId: entityType === 'project' ? entityId : null,
      summary: `Jegyzet törölve: ${current.body.slice(0, 80)}`,
    });
  }

  private async get(entityType: NoteEntity, entityId: string, noteId: string): Promise<Note> {
    const [row] = await this.txHost.tx.query<NoteRow[]>(
      `${SELECT} WHERE n.id = $1 AND n.entity_type = $2 AND n.entity_id = $3`,
      [noteId, entityType, entityId],
    );
    if (!row) throw new NotFoundException('Note not found.');
    return toNote(row);
  }

  private async lockOwned(
    entityType: NoteEntity,
    entityId: string,
    noteId: string,
    canModerate: boolean,
  ): Promise<{ version: number; body: string }> {
    const [row] = await this.txHost.tx.query<
      { version: number; body: string; created_by: string | null }[]
    >(
      'SELECT version, body, created_by FROM notes WHERE id = $1 AND entity_type = $2 AND entity_id = $3 FOR UPDATE',
      [noteId, entityType, entityId],
    );
    if (!row) throw new NotFoundException('Note not found.');
    if (!canModerate && row.created_by !== this.context.userId) {
      throw new ForbiddenException('Only the author can change this note.');
    }
    return row;
  }
}

@Global()
@Module({ providers: [NotesService], exports: [NotesService] })
export class NotesModule {}
