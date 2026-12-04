import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ValidationProblem } from '../../common/errors/problem.exception.js';
import { AppConfig } from '../../config/app-config.js';
import { RequestContext } from '../access-control/request-context.js';
import { type SniffedType, sniffFileType } from './file-type.js';

export interface StoredFile {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface StoreOptions {
  /** Accepted real types; anything else is rejected with a field error. */
  allowed: readonly SniffedType['mime'][];
  maxBytes: number;
  /** Form field name, for the error message. */
  field?: string;
}

// Control characters are exactly what must be removed (header injection in downloads).
// oxlint-disable-next-line no-control-regex
const UNSAFE_NAME_CHARS = /[\u0000-\u001f\u007f"<>|:*?]/g;

/** Keeps only safe characters of an uploaded file name (for display and download headers). */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.normalize('NFC').replace(UNSAFE_NAME_CHARS, '').trim();
  return (cleaned || 'file').slice(0, 200);
}

/**
 * Stores uploaded files on local disk (`STORAGE_DIR`, a Docker volume) under random keys,
 * with metadata in `file_objects`. The bytes are written before the row is inserted; if the
 * transaction rolls back, an orphan file may remain, which a later cleanup job can remove.
 */
@Injectable()
export class FileStorageService implements OnModuleInit {
  private readonly root: string;

  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    config: AppConfig,
  ) {
    this.root = resolve(config.env.STORAGE_DIR);
  }

  async onModuleInit(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }

  async store(buffer: Buffer, originalName: string, options: StoreOptions): Promise<StoredFile> {
    const field = options.field ?? 'file';
    if (buffer.length === 0) {
      throw new ValidationProblem([{ field, code: 'empty', message: 'The file is empty.' }]);
    }
    if (buffer.length > options.maxBytes) {
      throw new ValidationProblem([
        {
          field,
          code: 'tooLarge',
          message: `The file is larger than ${Math.round(options.maxBytes / 1024 / 1024)} MB.`,
        },
      ]);
    }
    const type = sniffFileType(buffer);
    if (!type || !options.allowed.includes(type.mime)) {
      throw new ValidationProblem([
        { field, code: 'fileType', message: 'This file type is not allowed.' },
      ]);
    }

    const now = new Date();
    const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${type.ext}`;
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    const temp = `${path}.part`;
    await writeFile(temp, buffer, { flag: 'wx', mode: 0o640 });
    await rename(temp, path);

    const name = safeFileName(originalName);
    const [row] = await this.txHost.tx.query<{ id: string }[]>(
      `INSERT INTO file_objects (storage_key, original_name, mime_type, size_bytes, sha256, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        key,
        name,
        type.mime,
        buffer.length,
        createHash('sha256').update(buffer).digest(),
        this.context.userId,
      ],
    );
    return { id: row!.id, originalName: name, mimeType: type.mime, sizeBytes: buffer.length };
  }

  async open(id: string): Promise<StoredFile & { stream: Readable }> {
    const [row] = await this.txHost.tx.query<
      { storage_key: string; original_name: string; mime_type: string; size_bytes: string }[]
    >('SELECT storage_key, original_name, mime_type, size_bytes FROM file_objects WHERE id = $1', [
      id,
    ]);
    if (!row) throw new NotFoundException('File not found.');
    const path = this.pathOf(row.storage_key);
    try {
      await stat(path);
    } catch {
      throw new NotFoundException('File not found.');
    }
    return {
      id,
      originalName: row.original_name,
      mimeType: row.mime_type,
      sizeBytes: Number(row.size_bytes),
      stream: createReadStream(path),
    };
  }

  /** Deletes the bytes of a file whose row was already removed (best effort). */
  async removeBytes(storageKey: string): Promise<void> {
    await rm(this.pathOf(storageKey), { force: true });
  }

  private pathOf(key: string): string {
    const path = resolve(join(this.root, key));
    if (!path.startsWith(this.root + sep)) throw new Error('Storage key escapes the storage root');
    return path;
  }
}
