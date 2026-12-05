/** RFC 6266 Content-Disposition value with an ASCII fallback and the UTF-8 name. */
export function contentDisposition(
  name: string,
  type: 'attachment' | 'inline' = 'attachment',
): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** Shorthand for a download. */
export const attachment = (name: string): string => contentDisposition(name, 'attachment');
