import { SnakeNamingStrategy, toSnakeCase } from './snake-naming.strategy.js';

describe('toSnakeCase', () => {
  it.each([
    ['projectId', 'project_id'],
    ['CostEstimateRevision', 'cost_estimate_revision'],
    ['vatRatePercent', 'vat_rate_percent'],
    ['HTTPRequest', 'http_request'],
    ['qty2Delta', 'qty2_delta'],
    ['already_snake', 'already_snake'],
  ])('%s → %s', (input, expected) => {
    expect(toSnakeCase(input)).toBe(expected);
  });
});

describe('SnakeNamingStrategy', () => {
  const strategy = new SnakeNamingStrategy();

  it('keeps explicit table names and snake-cases class names', () => {
    expect(strategy.tableName('ProjectPhase', 'project_phases')).toBe('project_phases');
    expect(strategy.tableName('ProjectPhase', undefined)).toBe('project_phase');
  });

  it('snake-cases columns, including embedded prefixes', () => {
    expect(strategy.columnName('plannedStart', '', [])).toBe('planned_start');
    expect(strategy.columnName('postalCode', '', ['siteAddress'])).toBe('site_address_postal_code');
    expect(strategy.columnName('ignored', 'customName', [])).toBe('custom_name');
  });

  it('names join columns after the relation', () => {
    expect(strategy.joinColumnName('project', 'id')).toBe('project_id');
  });

  it('builds readable constraint names', () => {
    expect(strategy.primaryKeyName('projects')).toBe('pk_projects');
    expect(strategy.foreignKeyName('tasks', ['project_id'])).toBe('fk_tasks_project_id');
    expect(
      strategy.uniqueConstraintName('quotation_revisions', ['revision_no', 'quotation_id']),
    ).toBe('uq_quotation_revisions_quotation_id_revision_no');
  });

  it('distinguishes partial indexes and checks by their expression', () => {
    const a = strategy.indexName('tasks', ['due_date'], "status <> 'completed'");
    const b = strategy.indexName('tasks', ['due_date'], "status <> 'cancelled'");
    expect(a).toMatch(/^idx_tasks_due_date_[0-9a-f]{8}$/);
    expect(a).not.toBe(b);
    expect(strategy.checkConstraintName('projects', 'planned_end >= planned_start')).toMatch(
      /^chk_projects_[0-9a-f]{8}$/,
    );
  });

  it('keeps identifiers within the PostgreSQL 63-character limit', () => {
    const name = strategy.foreignKeyName('project_material_requirements', [
      'source_cost_estimate_item_material_id',
      'project_id',
    ]);
    expect(name.length).toBeLessThanOrEqual(63);
    expect(name).toMatch(/^fk_project_material_requirements_.*_[0-9a-f]{8}$/);
  });
});
