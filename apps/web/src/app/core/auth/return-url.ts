/** Only same-app paths are accepted as a return address (no open redirects). */
export function safeReturnUrl(url: string | null): string {
  return url &&
    url.startsWith('/') &&
    !url.startsWith('//') &&
    !url.startsWith('/\\') &&
    !url.startsWith('/login')
    ? url
    : '/';
}
