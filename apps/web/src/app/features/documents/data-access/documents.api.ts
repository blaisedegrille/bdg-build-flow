import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  DocumentCategory,
  DocumentDetail,
  DocumentEntityType,
  DocumentSummary,
  ItemResponse,
  ListResponse,
  UpdateDocumentRequest,
  UploadDocumentFields,
} from '@buildflow/contracts';
import { type Observable, map, shareReplay } from 'rxjs';
import { apiUrl } from '../../../core/api/api-url';
import { type ListQuery, toHttpParams } from '../../../shared/data/list-query';

const data = <T>(r: ItemResponse<T>): T => r.data;

/** The document library: uploads, versions, links and downloads (as blobs, with auth). */
@Injectable({ providedIn: 'root' })
export class DocumentsApi {
  private readonly http = inject(HttpClient);
  private categoriesCache: Observable<DocumentCategory[]> | null = null;

  categories(): Observable<DocumentCategory[]> {
    this.categoriesCache ??= this.http
      .get<ItemResponse<DocumentCategory[]>>(apiUrl('documents/categories'))
      .pipe(map(data), shareReplay(1));
    return this.categoriesCache;
  }

  list(query: ListQuery): Observable<ListResponse<DocumentSummary>> {
    return this.http.get<ListResponse<DocumentSummary>>(apiUrl('documents'), {
      params: toHttpParams(query),
    });
  }

  get(id: string): Observable<DocumentDetail> {
    return this.http.get<ItemResponse<DocumentDetail>>(apiUrl(`documents/${id}`)).pipe(map(data));
  }

  upload(file: File, fields: UploadDocumentFields): Observable<DocumentDetail> {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (value) form.append(key, value as string);
    }
    form.append('file', file, file.name);
    return this.http.post<ItemResponse<DocumentDetail>>(apiUrl('documents'), form).pipe(map(data));
  }

  newVersion(id: string, file: File, comment: string): Observable<DocumentDetail> {
    const form = new FormData();
    if (comment) form.append('comment', comment);
    form.append('file', file, file.name);
    return this.http
      .post<ItemResponse<DocumentDetail>>(apiUrl(`documents/${id}/versions`), form)
      .pipe(map(data));
  }

  update(id: string, body: UpdateDocumentRequest): Observable<DocumentDetail> {
    return this.http
      .patch<ItemResponse<DocumentDetail>>(apiUrl(`documents/${id}`), body)
      .pipe(map(data));
  }

  unlink(id: string, entityType: DocumentEntityType, entityId: string): Observable<DocumentDetail> {
    return this.http
      .delete<ItemResponse<DocumentDetail>>(
        apiUrl(`documents/${id}/links/${entityType}/${entityId}`),
      )
      .pipe(map(data));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(apiUrl(`documents/${id}`));
  }

  download(id: string, versionId?: string): Observable<Blob> {
    return this.http.get(apiUrl(`documents/${id}/download`), {
      params: versionId ? { versionId } : {},
      responseType: 'blob',
    });
  }
}

/** Saves a downloaded blob under its file name. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
