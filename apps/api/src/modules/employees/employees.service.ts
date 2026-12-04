import { Injectable, NotFoundException } from '@nestjs/common';
import type { Employee, ListResponse } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { StaleVersionProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import { pageOffset, parseSort, toListResponse } from '../../common/pagination/pagination.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ActivityLogService, diffChanges } from '../activity-log/activity-log.service.js';
import { EmployeeEntity } from '../identity/entities/index.js';
import type { CreateEmployeeDto, EmployeeQueryDto, UpdateEmployeeDto } from './employees.dto.js';

const SORTABLE = {
  fullName: 'e.fullName',
  trade: 'e.trade',
  hiredOn: 'e.hiredOn',
  createdAt: 'e.createdAt',
};

function toEmployee(e: EmployeeEntity, userId: string | null): Employee {
  return {
    id: e.id,
    fullName: e.fullName,
    trade: e.trade,
    phone: e.phone,
    email: e.email,
    employmentType: e.employmentType,
    isActive: e.isActive,
    hiredOn: e.hiredOn,
    leftOn: e.leftOn,
    notes: e.notes,
    userId,
    version: e.version,
  };
}

const blankToNull = (v: string | null | undefined): string | null | undefined =>
  v === undefined ? undefined : v === null || v.trim() === '' ? null : v.trim();

@Injectable()
export class EmployeesService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly activity: ActivityLogService,
  ) {}

  private get repo() {
    return this.txHost.tx.getRepository(EmployeeEntity);
  }

  async list(page: EmployeeQueryDto): Promise<ListResponse<Employee>> {
    const qb = this.repo
      .createQueryBuilder('e')
      .leftJoin('users', 'u', 'u.employee_id = e.id')
      .addSelect('u.id', 'user_id');
    if (page.active) qb.andWhere('e.isActive = :active', { active: page.active === 'true' });
    if (page.search?.trim()) {
      qb.andWhere(
        'immutable_unaccent(lower(e.full_name)) LIKE immutable_unaccent(lower(:search))',
        {
          search: `%${page.search.trim().replace(/[\\%_]/g, '\\$&')}%`,
        },
      );
    }
    for (const term of parseSort(page.sort, SORTABLE, [
      { column: 'e.fullName', direction: 'ASC' },
    ])) {
      qb.addOrderBy(term.column, term.direction);
    }
    qb.addOrderBy('e.id').offset(pageOffset(page)).limit(page.pageSize);
    const total = await qb.getCount();
    const { entities, raw } = await qb.getRawAndEntities<{ user_id: string | null }>();
    return toListResponse(
      entities.map((e, i) => toEmployee(e, raw[i]?.user_id ?? null)),
      total,
      page,
    );
  }

  async get(id: string): Promise<Employee> {
    const employee = await this.repo.findOne({ where: { id } });
    if (!employee) throw new NotFoundException('Employee not found.');
    const [user] = await this.txHost.tx.query<{ id: string }[]>(
      'SELECT id FROM users WHERE employee_id = $1',
      [id],
    );
    return toEmployee(employee, user?.id ?? null);
  }

  @Transactional()
  async create(dto: CreateEmployeeDto, actor: AuthUser): Promise<Employee> {
    this.checkDates(dto.hiredOn, dto.leftOn);
    const result = await this.repo.insert({
      fullName: dto.fullName.trim(),
      trade: blankToNull(dto.trade) ?? null,
      phone: blankToNull(dto.phone) ?? null,
      email: blankToNull(dto.email) ?? null,
      employmentType: dto.employmentType ?? 'employee',
      isActive: dto.isActive ?? true,
      hiredOn: dto.hiredOn ?? null,
      leftOn: dto.leftOn ?? null,
      notes: blankToNull(dto.notes) ?? null,
      createdBy: actor.id,
      updatedBy: actor.id,
    });
    const employee = await this.get((result.identifiers[0] as { id: string }).id);
    await this.activity.record({
      action: 'employee.created',
      entityType: 'employee',
      entityId: employee.id,
      summary: `Új munkatárs: ${employee.fullName}`,
    });
    return employee;
  }

  @Transactional()
  async update(id: string, dto: UpdateEmployeeDto, actor: AuthUser): Promise<Employee> {
    const current = await this.repo
      .createQueryBuilder('e')
      .where('e.id = :id', { id })
      .setLock('pessimistic_write')
      .getOne();
    if (!current) throw new NotFoundException('Employee not found.');
    if (current.version !== dto.version) throw new StaleVersionProblem();

    const next = {
      fullName: dto.fullName?.trim() ?? current.fullName,
      trade: blankToNull(dto.trade) ?? (dto.trade === undefined ? current.trade : null),
      phone: blankToNull(dto.phone) ?? (dto.phone === undefined ? current.phone : null),
      email: blankToNull(dto.email) ?? (dto.email === undefined ? current.email : null),
      employmentType: dto.employmentType ?? current.employmentType,
      isActive: dto.isActive ?? current.isActive,
      hiredOn: dto.hiredOn === undefined ? current.hiredOn : dto.hiredOn,
      leftOn: dto.leftOn === undefined ? current.leftOn : dto.leftOn,
      notes: blankToNull(dto.notes) ?? (dto.notes === undefined ? current.notes : null),
    };
    this.checkDates(next.hiredOn, next.leftOn);
    await this.repo.update({ id }, { ...next, updatedBy: actor.id, version: current.version + 1 });
    const {
      createdAt: _c,
      updatedAt: _u,
      createdBy: _cb,
      updatedBy: _ub,
      version: _v,
      id: _id,
      ...before
    } = current;
    await this.activity.record({
      action: 'employee.updated',
      entityType: 'employee',
      entityId: id,
      summary: `Munkatárs módosítva: ${next.fullName}`,
      changes: diffChanges(before, next),
    });
    return this.get(id);
  }

  private checkDates(hiredOn: string | null | undefined, leftOn: string | null | undefined): void {
    if (hiredOn && leftOn && leftOn < hiredOn) {
      throw new ValidationProblem([
        {
          field: 'leftOn',
          code: 'beforeHiredOn',
          message: 'The leaving date cannot be before the hiring date.',
        },
      ]);
    }
  }
}
