import { API_PREFIX, API_VERSION } from '@buildflow/contracts';

/** Base path of every API call. Same origin: nginx (production) or the dev proxy forwards it. */
export const API_BASE_URL = `/${API_PREFIX}/v${API_VERSION}`;

export function apiUrl(path: string): string {
  return `${API_BASE_URL}/${path.replace(/^\/+/, '')}`;
}
