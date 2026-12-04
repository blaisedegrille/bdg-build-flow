export type ComponentStatus = 'up' | 'down';

/** Response of `GET /api/v1/health`. */
export interface HealthStatus {
  status: 'ok' | 'degraded';
  version: string;
  checks: {
    database: ComponentStatus;
  };
}
