import { Injectable, NotFoundException } from '@nestjs/common';
import type { EmployeeCostRate } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { toFixedString } from '../../common/decimal/decimal.js';
import { BusinessRuleProblem } from '../../common/errors/problem.exception.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import type { AddEmployeeCostRateDto } from './employees.dto.js';

interface RateRow {
  id: string;
  hourly_cost: string;
  valid_from: string;
  valid_to: string | null;
  created_at: Date;
}

/**
 * Employees' hourly costs over time, used to price approved work reports. Rates only move
 * forward: a new rate ends the current one, so past report costs never change.
 */
@Injectable()
export class EmployeeCostRatesService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  async list(employeeId: string): Promise<EmployeeCostRate[]> {
    await this.assertEmployee(employeeId);
    const rows = await this.query<RateRow[]>(
      `SELECT id, hourly_cost::text, valid_from::text, valid_to::text, created_at
         FROM employee_cost_rates WHERE employee_id = $1 ORDER BY valid_from DESC`,
      [employeeId],
    );
    return rows.map(toRate);
  }

  @Transactional()
  async add(employeeId: string, dto: AddEmployeeCostRateDto): Promise<EmployeeCostRate[]> {
    const name = await this.assertEmployee(employeeId, true);
    const [latest] = await this.query<{ valid_from: string }[]>(
      `SELECT valid_from::text FROM employee_cost_rates WHERE employee_id = $1
        ORDER BY valid_from DESC LIMIT 1`,
      [employeeId],
    );
    if (latest && dto.validFrom <= latest.valid_from) {
      throw new BusinessRuleProblem('A new rate must start after the latest one.', [
        { field: 'validFrom', code: 'notAfterLatest', message: `After ${latest.valid_from}.` },
      ]);
    }
    await this.query(
      `UPDATE employee_cost_rates SET valid_to = $2 WHERE employee_id = $1 AND valid_to IS NULL`,
      [employeeId, dto.validFrom],
    );
    await this.query(
      `INSERT INTO employee_cost_rates (employee_id, hourly_cost, valid_from, created_by)
       VALUES ($1, $2, $3, $4)`,
      [employeeId, toFixedString(dto.hourlyCost, 4), dto.validFrom, this.context.userId],
    );
    await this.activity.record({
      action: 'employee.cost-rate',
      entityType: 'employee',
      entityId: employeeId,
      summary: `Óradíj (önköltség) ${name}: ${toFixedString(dto.hourlyCost)} Ft, ${dto.validFrom}-tól`,
    });
    return this.list(employeeId);
  }

  private async assertEmployee(id: string, lock = false): Promise<string> {
    const [e] = await this.query<{ full_name: string }[]>(
      `SELECT full_name FROM employees WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
      [id],
    );
    if (!e) throw new NotFoundException('Employee not found.');
    return e.full_name;
  }
}

function toRate(r: RateRow): EmployeeCostRate {
  return {
    id: r.id,
    hourlyCost: r.hourly_cost,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    createdAt: r.created_at.toISOString(),
  };
}
