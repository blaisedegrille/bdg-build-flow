import { Injectable, NotFoundException } from '@nestjs/common';
import type { EquipmentCondition, EquipmentStatus, ServiceKind } from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { StaleVersionProblem } from '../../common/errors/problem.exception.js';
import { RequestContext } from '../access-control/request-context.js';
import { deriveStatus } from './equipment-rules.js';

export interface LockedEquipment {
  id: string;
  name: string;
  internal_code: string;
  status: EquipmentStatus;
  condition: EquipmentCondition;
  version: number;
}

export interface OpenAssignment {
  id: string;
  project_id: string | null;
  employee_id: string | null;
}

/** Row locking and the derived status, shared by the register and the service records. */
@Injectable()
export class EquipmentStatusService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async lock(id: string, version?: number): Promise<LockedEquipment> {
    const [e] = await this.query<LockedEquipment[]>(
      `SELECT id, name, internal_code, status, condition, version FROM equipment WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!e) throw new NotFoundException('Equipment not found.');
    if (version !== undefined && e.version !== version) throw new StaleVersionProblem();
    return e;
  }

  async openAssignment(id: string): Promise<OpenAssignment | undefined> {
    const [a] = await this.query<OpenAssignment[]>(
      `SELECT id, project_id, employee_id FROM equipment_assignments
        WHERE equipment_id = $1 AND returned_at IS NULL`,
      [id],
    );
    return a;
  }

  async inProgressKinds(id: string): Promise<ServiceKind[]> {
    const rows = await this.query<{ kind: ServiceKind }[]>(
      `SELECT DISTINCT kind FROM equipment_service_records WHERE equipment_id = $1 AND status = 'in_progress'`,
      [id],
    );
    return rows.map((r) => r.kind);
  }

  /** Recomputes the status after an assignment or a service record changed. */
  async sync(id: string): Promise<EquipmentStatus> {
    const e = await this.lock(id);
    const next = deriveStatus({
      current: e.status,
      hasOpenAssignment: !!(await this.openAssignment(id)),
      inProgress: await this.inProgressKinds(id),
    });
    if (next !== e.status) await this.set(id, next);
    return next;
  }

  async set(id: string, status: EquipmentStatus): Promise<void> {
    await this.query(
      `UPDATE equipment SET status = $2, updated_by = $3, version = version + 1 WHERE id = $1`,
      [id, status, this.context.userId],
    );
  }
}
