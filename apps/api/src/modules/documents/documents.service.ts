import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  DocumentCategory,
  DocumentDetail,
  DocumentEntityType,
  DocumentFileInfo,
  DocumentLink,
  DocumentSummary,
  DocumentVersion,
  ListResponse,
  PermissionKey,
} from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import type { Readable } from 'node:stream';
import { SqlParams, clean, searchCondition } from '../../common/database/sql.js';
import { StaleVersionProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import { pageOffset } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { FileStorageService, type StoredFile } from '../files/file-storage.service.js';
import { IMAGE_TYPES, OFFICE_TYPES } from '../files/file-type.js';
import type {
  DocumentLinkDto,
  DocumentQueryDto,
  UpdateDocumentDto,
  UploadDocumentDto,
} from './documents.dto.js';

export const DOCUMENT_MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED = [...IMAGE_TYPES, 'application/pdf', ...OFFICE_TYPES] as const;

/** Tables of the entities that are linked without a project (existence check). */
const ENTITY_TABLES: Record<
  Exclude<DocumentEntityType, 'project' | 'task' | 'work_report'>,
  string
> = {
  customer: 'customers',
  quotation: 'quotations',
  cost_estimate: 'cost_estimates',
  supplier: 'suppliers',
  equipment: 'equipment',
  expense: 'expenses',
  invoice: 'invoices',
};

const LINK_LABEL = `CASE l.entity_type
  WHEN 'project' THEN (SELECT x.project_no || ' · ' || x.name FROM projects x WHERE x.id = l.entity_id)
  WHEN 'customer' THEN (SELECT x.name FROM customers x WHERE x.id = l.entity_id)
  WHEN 'quotation' THEN (SELECT x.quotation_no FROM quotations x WHERE x.id = l.entity_id)
  WHEN 'cost_estimate' THEN (SELECT x.estimate_no FROM cost_estimates x WHERE x.id = l.entity_id)
  WHEN 'supplier' THEN (SELECT x.name FROM suppliers x WHERE x.id = l.entity_id)
  WHEN 'equipment' THEN (SELECT x.internal_code || ' · ' || x.name FROM equipment x WHERE x.id = l.entity_id)
  WHEN 'work_report' THEN (SELECT x.report_no FROM work_reports x WHERE x.id = l.entity_id)
  WHEN 'task' THEN (SELECT x.title FROM tasks x WHERE x.id = l.entity_id)
  WHEN 'expense' THEN (SELECT x.expense_no FROM expenses x WHERE x.id = l.entity_id)
  WHEN 'invoice' THEN (SELECT x.invoice_number FROM invoices x WHERE x.id = l.entity_id)
END`;

const SELECT = `
  SELECT d.id, d.title, d.description, d.created_at, d.updated_at, d.version,
         c.id AS category_id, c.name AS category_name,
         v.id AS version_id, v.version_no, v.uploaded_at, f.original_name, f.mime_type,
         f.size_bytes::text AS size_bytes, u.id AS uploader_id, u.full_name AS uploader_name,
         (SELECT count(*) FROM document_versions dv WHERE dv.document_id = d.id)::int AS version_count,
         coalesce((SELECT json_agg(json_build_object('entityType', l.entity_type, 'entityId', l.entity_id,
                                                     'label', coalesce(${LINK_LABEL}, '–'))
                                   ORDER BY l.created_at)
                     FROM document_links l WHERE l.document_id = d.id), '[]') AS links
    FROM documents d
    JOIN document_versions v ON v.id = d.current_version_id
    JOIN file_objects f ON f.id = v.file_id
    LEFT JOIN document_categories c ON c.id = d.category_id
    LEFT JOIN users u ON u.id = v.uploaded_by`;

interface Row {
  id: string;
  title: string;
  description: string | null;
  created_at: Date;
  updated_at: Date;
  version: number;
  category_id: string | null;
  category_name: string | null;
  version_id: string;
  version_no: number;
  uploaded_at: Date;
  original_name: string;
  mime_type: string;
  size_bytes: string;
  uploader_id: string | null;
  uploader_name: string | null;
  version_count: number;
  links: DocumentLink[];
}

const fileInfo = (r: {
  version_id: string;
  version_no: number;
  uploaded_at: Date;
  original_name: string;
  mime_type: string;
  size_bytes: string;
  uploader_id: string | null;
  uploader_name: string | null;
}): DocumentFileInfo => ({
  versionId: r.version_id,
  versionNo: r.version_no,
  fileName: r.original_name,
  mimeType: r.mime_type,
  sizeBytes: Number(r.size_bytes),
  uploadedAt: r.uploaded_at.toISOString(),
  uploadedBy: r.uploader_id ? { id: r.uploader_id, fullName: r.uploader_name ?? '' } : null,
});

const toSummary = (r: Row): DocumentSummary => ({
  id: r.id,
  title: r.title,
  category: r.category_id ? { id: r.category_id, name: r.category_name ?? '' } : null,
  current: fileInfo(r),
  versionCount: r.version_count,
  links: r.links,
  updatedAt: r.updated_at.toISOString(),
});

const stripExtension = (name: string): string => name.replace(/\.[^.]+$/, '') || name;

/**
 * The document library (docs/architecture.md 4.13). Scope `all` sees every document;
 * `assigned` sees what it uploaded and what is linked to a project it can see (directly,
 * or through a task or work report). Links to anything else need the `all` scope.
 */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly activity: ActivityLogService,
    private readonly files: FileStorageService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  /** SQL condition on `d` (documents). */
  private visibility(user: AuthUser, permission: PermissionKey, params: SqlParams): string {
    const scope = user.permissions[permission];
    if (!scope) return 'FALSE';
    if (scope === 'all') return 'TRUE';
    const projects = this.access.condition(user, permission, 'vp', params);
    return `(d.created_by = ${params.add(user.id)} OR EXISTS (
      SELECT 1 FROM document_links vl
        LEFT JOIN tasks vt ON vl.entity_type = 'task' AND vt.id = vl.entity_id
        LEFT JOIN work_reports vw ON vl.entity_type = 'work_report' AND vw.id = vl.entity_id
        JOIN projects vp ON vp.id = CASE vl.entity_type WHEN 'project' THEN vl.entity_id
                                                         WHEN 'task' THEN vt.project_id
                                                         WHEN 'work_report' THEN vw.project_id END
       WHERE vl.document_id = d.id AND vp.deleted_at IS NULL AND ${projects}))`;
  }

  async categories(): Promise<DocumentCategory[]> {
    return this.query<DocumentCategory[]>(
      'SELECT id, name FROM document_categories WHERE is_active ORDER BY sort_order, name',
    );
  }

  async list(user: AuthUser, q: DocumentQueryDto): Promise<ListResponse<DocumentSummary>> {
    const params = new SqlParams();
    const where = ['d.deleted_at IS NULL', this.visibility(user, 'documents.read', params)];
    if (q.entityType && q.entityId) {
      where.push(`EXISTS (SELECT 1 FROM document_links fl WHERE fl.document_id = d.id
        AND fl.entity_type = ${params.add(q.entityType)} AND fl.entity_id = ${params.add(q.entityId)})`);
    }
    if (q.categoryId) where.push(`d.category_id = ${params.add(q.categoryId)}`);
    if (q.search?.trim()) {
      where.push(
        `(${searchCondition('d.title', q.search, params)} OR ${searchCondition('f.original_name', q.search, params)})`,
      );
    }
    if (q.kind === 'image') where.push(`f.mime_type LIKE 'image/%'`);
    if (q.kind === 'pdf') where.push(`f.mime_type = 'application/pdf'`);
    if (q.kind === 'office') where.push(`f.mime_type LIKE 'application/vnd.openxmlformats%'`);
    const rows = await this.query<(Row & { total: string })[]>(
      `SELECT * FROM (${SELECT.replace('SELECT d.id,', 'SELECT count(*) OVER () AS total, d.id,')}
                      WHERE ${where.join(' AND ')}) x
        ORDER BY x.updated_at DESC, x.id
        LIMIT ${params.add(q.pageSize)} OFFSET ${params.add(pageOffset(q))}`,
      params.values,
    );
    return {
      data: rows.map(toSummary),
      meta: { page: q.page, pageSize: q.pageSize, total: Number(rows[0]?.total ?? 0) },
    };
  }

  async get(
    user: AuthUser,
    id: string,
    permission: PermissionKey = 'documents.read',
  ): Promise<DocumentDetail> {
    const params = new SqlParams();
    const idParam = params.add(id);
    const [row] = await this.query<Row[]>(
      `${SELECT} WHERE d.id = ${idParam} AND d.deleted_at IS NULL AND ${this.visibility(user, permission, params)}`,
      params.values,
    );
    if (!row) {
      if (permission !== 'documents.read') {
        await this.get(user, id);
        throw new ForbiddenException('You may not change this document.');
      }
      throw new NotFoundException('Document not found.');
    }
    const versions = await this.query<
      (Omit<Row, 'links' | 'version_count'> & { comment: string | null })[]
    >(
      `SELECT v.id AS version_id, v.version_no, v.uploaded_at, v.comment, f.original_name, f.mime_type,
              f.size_bytes::text AS size_bytes, u.id AS uploader_id, u.full_name AS uploader_name
         FROM document_versions v JOIN file_objects f ON f.id = v.file_id
         LEFT JOIN users u ON u.id = v.uploaded_by
        WHERE v.document_id = $1 ORDER BY v.version_no DESC`,
      [id],
    );
    return {
      ...toSummary(row),
      description: row.description,
      versions: versions.map((v): DocumentVersion => ({ ...fileInfo(v), comment: v.comment })),
      createdAt: row.created_at.toISOString(),
      version: row.version,
    };
  }

  @Transactional()
  async upload(
    user: AuthUser,
    file: { buffer: Buffer; originalname: string },
    dto: UploadDocumentDto,
  ): Promise<DocumentDetail> {
    const entityType = clean(dto.entityType) ?? null;
    const entityId = clean(dto.entityId) ?? null;
    if (!entityType !== !entityId) {
      throw new ValidationProblem([
        { field: 'entityId', code: 'pair', message: 'Give both the entity type and id.' },
      ]);
    }
    const projectId = entityType
      ? await this.assertCanLink(user, entityType, entityId!)
      : this.requireAll(user);
    const categoryId = clean(dto.categoryId) ?? null;
    if (categoryId) await this.assertCategory(categoryId);
    const stored = await this.files.store(file.buffer, file.originalname, {
      allowed: ALLOWED,
      maxBytes: DOCUMENT_MAX_BYTES,
    });
    const title = clean(dto.title) ?? stripExtension(stored.originalName);
    const [doc] = await this.query<{ id: string }[]>(
      `INSERT INTO documents (category_id, title, description, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $4) RETURNING id`,
      [categoryId, title, clean(dto.description) ?? null, user.id],
    );
    const id = doc!.id;
    await this.addVersion(id, 1, stored, null, user);
    if (entityType) {
      await this.query(
        'INSERT INTO document_links (document_id, entity_type, entity_id, created_by) VALUES ($1, $2, $3, $4)',
        [id, entityType, entityId, user.id],
      );
    }
    await this.activity.record({
      action: 'document.uploaded',
      entityType: 'document',
      entityId: id,
      projectId,
      summary: `Dokumentum feltöltve: ${title}`,
    });
    return this.get(user, id);
  }

  @Transactional()
  async newVersion(
    user: AuthUser,
    id: string,
    file: { buffer: Buffer; originalname: string },
    comment: string | undefined,
  ): Promise<DocumentDetail> {
    const doc = await this.get(user, id, 'documents.manage');
    await this.query('SELECT 1 FROM documents WHERE id = $1 FOR UPDATE', [id]);
    const stored = await this.files.store(file.buffer, file.originalname, {
      allowed: ALLOWED,
      maxBytes: DOCUMENT_MAX_BYTES,
    });
    const [next] = await this.query<{ n: number }[]>(
      'SELECT coalesce(max(version_no), 0)::int + 1 AS n FROM document_versions WHERE document_id = $1',
      [id],
    );
    await this.addVersion(id, next!.n, stored, clean(comment) ?? null, user);
    await this.activity.record({
      action: 'document.version_added',
      entityType: 'document',
      entityId: id,
      projectId: this.projectOf(doc.links),
      summary: `Új változat (${next!.n}.): ${doc.title}`,
    });
    return this.get(user, id);
  }

  @Transactional()
  async update(user: AuthUser, id: string, dto: UpdateDocumentDto): Promise<DocumentDetail> {
    const doc = await this.get(user, id, 'documents.manage');
    if (doc.version !== dto.version) throw new StaleVersionProblem();
    if (dto.categoryId) await this.assertCategory(dto.categoryId);
    const [row] = await this.query<unknown[]>(
      `UPDATE documents SET title = $2, category_id = $3, description = $4, updated_by = $5,
              version = version + 1
        WHERE id = $1 AND version = $6 RETURNING id`,
      [
        id,
        dto.title.trim(),
        dto.categoryId ?? null,
        clean(dto.description) ?? null,
        user.id,
        dto.version,
      ],
    );
    if (!row) throw new StaleVersionProblem();
    return this.get(user, id);
  }

  @Transactional()
  async link(user: AuthUser, id: string, dto: DocumentLinkDto): Promise<DocumentDetail> {
    await this.get(user, id, 'documents.manage');
    await this.assertCanLink(user, dto.entityType, dto.entityId);
    await this.query(
      `INSERT INTO document_links (document_id, entity_type, entity_id, created_by)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [id, dto.entityType, dto.entityId, user.id],
    );
    return this.get(user, id);
  }

  @Transactional()
  async unlink(user: AuthUser, id: string, dto: DocumentLinkDto): Promise<DocumentDetail> {
    await this.get(user, id, 'documents.manage');
    await this.assertCanLink(user, dto.entityType, dto.entityId);
    await this.query(
      'DELETE FROM document_links WHERE document_id = $1 AND entity_type = $2 AND entity_id = $3',
      [id, dto.entityType, dto.entityId],
    );
    return this.get(user, id);
  }

  @Transactional()
  async remove(user: AuthUser, id: string): Promise<void> {
    const doc = await this.get(user, id, 'documents.manage');
    await this.query(
      'UPDATE documents SET deleted_at = now(), deleted_by = $2, version = version + 1 WHERE id = $1',
      [id, user.id],
    );
    await this.activity.record({
      action: 'document.deleted',
      entityType: 'document',
      entityId: id,
      projectId: this.projectOf(doc.links),
      summary: `Dokumentum törölve: ${doc.title}`,
    });
  }

  /** The bytes of the current or a given version, after the visibility check. */
  async download(
    user: AuthUser,
    id: string,
    versionId?: string,
  ): Promise<StoredFile & { stream: Readable }> {
    const doc = await this.get(user, id);
    const version = versionId
      ? doc.versions.find((v) => v.versionId === versionId)
      : doc.versions.find((v) => v.versionId === doc.current.versionId);
    if (!version) throw new NotFoundException('Version not found.');
    const [row] = await this.query<{ file_id: string }[]>(
      'SELECT file_id FROM document_versions WHERE id = $1',
      [version.versionId],
    );
    return this.files.open(row!.file_id);
  }

  private async addVersion(
    documentId: string,
    versionNo: number,
    file: StoredFile,
    comment: string | null,
    user: AuthUser,
  ): Promise<void> {
    const [v] = await this.query<{ id: string }[]>(
      `INSERT INTO document_versions (document_id, version_no, file_id, comment, uploaded_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [documentId, versionNo, file.id, comment, user.id],
    );
    await this.query(
      'UPDATE documents SET current_version_id = $2, updated_by = $3, version = version + 1 WHERE id = $1',
      [documentId, v!.id, user.id],
    );
  }

  /**
   * Checks the user may attach documents to the entity; returns its project, if any.
   * Project, task and work report links follow project access; others need scope `all`.
   */
  private async assertCanLink(
    user: AuthUser,
    entityType: DocumentEntityType,
    entityId: string,
  ): Promise<string | null> {
    if (entityType === 'project') {
      await this.access.assertCanAccess(user, entityId, 'documents.manage');
      return entityId;
    }
    if (entityType === 'task' || entityType === 'work_report') {
      const table = entityType === 'task' ? 'tasks' : 'work_reports';
      const [row] = await this.query<{ project_id: string | null }[]>(
        `SELECT project_id FROM ${table} WHERE id = $1`,
        [entityId],
      );
      if (!row) throw new NotFoundException('Not found.');
      if (row.project_id) {
        await this.access.assertCanAccess(user, row.project_id, 'documents.manage');
        return row.project_id;
      }
      return this.requireAll(user);
    }
    this.requireAll(user);
    const [row] = await this.query<unknown[]>(
      `SELECT 1 FROM ${ENTITY_TABLES[entityType]} WHERE id = $1`,
      [entityId],
    );
    if (!row) throw new NotFoundException('Not found.');
    return null;
  }

  private requireAll(user: AuthUser): null {
    if (user.permissions['documents.manage'] !== 'all') {
      throw new ForbiddenException('Only documents of your projects can be managed.');
    }
    return null;
  }

  private async assertCategory(id: string): Promise<void> {
    const [row] = await this.query<unknown[]>(
      'SELECT 1 FROM document_categories WHERE id = $1 AND is_active',
      [id],
    );
    if (!row) {
      throw new ValidationProblem([
        { field: 'categoryId', code: 'unknown', message: 'Unknown category.' },
      ]);
    }
  }

  private projectOf(links: DocumentLink[]): string | null {
    return links.find((l) => l.entityType === 'project')?.entityId ?? null;
  }
}
