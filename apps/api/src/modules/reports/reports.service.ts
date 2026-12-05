import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { ReportInfo, ReportKey, ReportResult, ReportRow } from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { SqlParams } from '../../common/database/sql.js';
import { sum, toFixedString } from '../../common/decimal/decimal.js';
import { ValidationProblem } from '../../common/errors/problem.exception.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { REPORTS, REPORT_BY_KEY, type ReportDefinition } from './report-definitions.js';
import type { ReportQueryDto } from './reports.dto.js';

/** On screen; an export may hold more. */
export const SCREEN_ROWS = 2000;
export const EXPORT_ROWS = 50_000;
const MAX_PERIOD_DAYS = 3 * 366;

const toInfo = (d: ReportDefinition): ReportInfo => ({
  key: d.key,
  group: d.group,
  title: d.title,
  description: d.description,
  filters: d.filters,
});

/** Whether the user may run a report (besides reports.read, which the route checks). */
export function canRun(user: AuthUser, d: ReportDefinition): boolean {
  return d.requires.every((r) => {
    const scope = user.permissions[r.permission];
    return r.all ? scope === 'all' : !!scope;
  });
}

/**
 * Reports: one SQL query each, aggregated in the database, run in a read-only
 * transaction-free query. Rows are scoped like the lists they summarise.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
  ) {}

  available(user: AuthUser): ReportInfo[] {
    return REPORTS.filter((d) => canRun(user, d)).map(toInfo);
  }

  async run(
    user: AuthUser,
    key: string,
    q: ReportQueryDto,
    limit = SCREEN_ROWS,
  ): Promise<ReportResult> {
    const d = REPORT_BY_KEY.get(key as ReportKey);
    if (!d) throw new NotFoundException('Report not found.');
    if (!canRun(user, d)) throw new ForbiddenException('You may not run this report.');

    const period = d.filters.includes('period') ? await this.period(q) : null;
    const projectId = d.filters.includes('project') ? (q.projectId ?? null) : null;
    if (projectId) await this.access.assertCanAccess(user, projectId, 'projects.read');

    const params = new SqlParams();
    const finance = !!user.permissions['finance.read'];
    const sql = d.sql({
      params,
      from: period ? `${params.add(period.from)}::date` : 'NULL::date',
      to: period ? `${params.add(period.to)}::date` : 'NULL::date',
      projectId: projectId ? `${params.add(projectId)}::uuid` : null,
      finance,
      projects: (permission, alias) => this.access.condition(user, permission, alias, params),
    });
    const raw = await this.txHost.tx.query<ReportRow[]>(
      `${sql}\n LIMIT ${limit + 1}`,
      params.values,
    );
    const truncated = raw.length > limit;
    const columns = d.columns(finance);
    const rows = raw.slice(0, limit).map((row) => {
      const full = d.derive ? d.derive(row) : row;
      // Only the declared columns leave the server.
      return Object.fromEntries(columns.map((c) => [c.key, full[c.key] ?? null])) as ReportRow;
    });
    const summed = columns.filter((c) => c.total);
    const totals =
      summed.length === 0
        ? null
        : (Object.fromEntries(
            columns.map((c) => [
              c.key,
              c.total
                ? totalOf(
                    rows.map((r) => r[c.key] ?? '0'),
                    c.type === 'money',
                  )
                : null,
            ]),
          ) as ReportRow);
    return {
      info: toInfo(d),
      columns,
      rows,
      totals,
      from: period?.from ?? null,
      to: period?.to ?? null,
      truncated,
      generatedAt: new Date().toISOString(),
    };
  }

  /** Defaults: 1 January of this year to today (Budapest); at most three years. */
  private async period(q: ReportQueryDto): Promise<{ from: string; to: string }> {
    const [today] = await this.txHost.tx.query<{ today: string; year_start: string }[]>(
      `SELECT d::text AS today, date_trunc('year', d)::date::text AS year_start
         FROM (SELECT (now() AT TIME ZONE 'Europe/Budapest')::date AS d) x`,
    );
    const from = q.from ?? today!.year_start;
    const to = q.to ?? today!.today;
    const errors: { field: string; code: string; message: string }[] = [];
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (Number.isNaN(days)) {
      errors.push({ field: 'from', code: 'invalid', message: 'Not a valid date.' });
    } else if (days < 0) {
      errors.push({ field: 'to', code: 'beforeFrom', message: 'Must not be before the start.' });
    } else if (days > MAX_PERIOD_DAYS) {
      errors.push({ field: 'to', code: 'tooLong', message: 'At most three years.' });
    }
    if (errors.length > 0) throw new ValidationProblem(errors);
    return { from, to };
  }
}

/** Money to two decimals; anything else exact, without exponent notation. */
export function totalOf(values: string[], money: boolean): string {
  const total = sum(values);
  return money ? toFixedString(total) : total.toFixed();
}
