export const DOCUMENT_ENTITY_TYPES = [
  'project',
  'customer',
  'quotation',
  'cost_estimate',
  'supplier',
  'equipment',
  'work_report',
  'task',
  'expense',
  'invoice',
] as const;
export type DocumentEntityType = (typeof DOCUMENT_ENTITY_TYPES)[number];

export interface DocumentCategory {
  id: string;
  name: string;
}

export interface DocumentLink {
  entityType: DocumentEntityType;
  entityId: string;
  /** What it is, for display: a project number and name, a customer name… */
  label: string;
}

export interface DocumentFileInfo {
  versionId: string;
  versionNo: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: { id: string; fullName: string } | null;
}

export interface DocumentSummary {
  id: string;
  title: string;
  category: DocumentCategory | null;
  current: DocumentFileInfo;
  versionCount: number;
  links: DocumentLink[];
  updatedAt: string;
}

export interface DocumentVersion extends DocumentFileInfo {
  comment: string | null;
}

export interface DocumentDetail extends DocumentSummary {
  description: string | null;
  versions: DocumentVersion[];
  createdAt: string;
  version: number;
}

export interface DocumentQuery {
  entityType?: DocumentEntityType;
  entityId?: string;
  categoryId?: string;
  /** Title or file name. */
  search?: string;
  /** `image`, `pdf` or `office`. */
  kind?: 'image' | 'pdf' | 'office';
}

/** Multipart fields sent with the file when uploading a new document. */
export interface UploadDocumentFields {
  title?: string;
  categoryId?: string;
  description?: string;
  entityType?: DocumentEntityType;
  entityId?: string;
}

export interface UpdateDocumentRequest {
  title: string;
  categoryId: string | null;
  description: string | null;
  version: number;
}

export interface DocumentLinkRequest {
  entityType: DocumentEntityType;
  entityId: string;
}
