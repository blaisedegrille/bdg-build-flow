/**
 * Detects a file's real type from its first bytes. The browser-supplied MIME type is not
 * trusted: a renamed HTML or SVG file must never be stored and served as an image.
 */
export type SniffedType =
  | { mime: 'image/png'; ext: 'png' }
  | { mime: 'image/jpeg'; ext: 'jpg' }
  | { mime: 'image/webp'; ext: 'webp' }
  | { mime: 'application/pdf'; ext: 'pdf' }
  | { mime: typeof DOCX; ext: 'docx' }
  | { mime: typeof XLSX; ext: 'xlsx' };

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const startsWith = (buf: Buffer, bytes: number[], offset = 0): boolean =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

export function sniffFileType(buf: Buffer): SniffedType | null {
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { mime: 'image/png', ext: 'png' };
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d]))
    return { mime: 'application/pdf', ext: 'pdf' };
  // Office Open XML: a ZIP whose entries name the part types. Macro-enabled variants have
  // other content types and are not accepted.
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) && buf.includes('[Content_Types].xml')) {
    if (buf.includes('word/document.xml') && !buf.includes('vbaProject.bin')) {
      return { mime: DOCX, ext: 'docx' };
    }
    if (buf.includes('xl/workbook.xml') && !buf.includes('vbaProject.bin')) {
      return { mime: XLSX, ext: 'xlsx' };
    }
  }
  return null;
}

/** Office documents accepted in the document library. */
export const OFFICE_TYPES = [DOCX, XLSX] as const;

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
