import { createHash } from 'node:crypto';
import { DefaultNamingStrategy, type NamingStrategyInterface, Table } from 'typeorm';

/** PostgreSQL truncates identifiers longer than this. */
const MAX_IDENTIFIER_LENGTH = 63;

export function toSnakeCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase();
}

/**
 * Database naming conventions (docs/architecture.md, section 4.1):
 * snake_case tables and columns, readable constraint names such as
 * `fk_tasks_project_id`. Names that would exceed 63 characters are shortened
 * with a hash suffix so they stay unique.
 */
export class SnakeNamingStrategy extends DefaultNamingStrategy implements NamingStrategyInterface {
  override tableName(targetName: string, userSpecifiedName: string | undefined): string {
    return userSpecifiedName ?? toSnakeCase(targetName);
  }

  override columnName(
    propertyName: string,
    customName: string,
    embeddedPrefixes: string[],
  ): string {
    return toSnakeCase([...embeddedPrefixes, customName || propertyName].join('_'));
  }

  override relationName(propertyName: string): string {
    return toSnakeCase(propertyName);
  }

  override joinColumnName(relationName: string, referencedColumnName: string): string {
    return toSnakeCase(`${relationName}_${referencedColumnName}`);
  }

  override joinTableName(
    firstTableName: string,
    secondTableName: string,
    firstPropertyName: string,
  ): string {
    return toSnakeCase(
      `${firstTableName}_${firstPropertyName.replace(/\./g, '_')}_${secondTableName}`,
    );
  }

  override joinTableColumnName(
    tableName: string,
    propertyName: string,
    columnName?: string,
  ): string {
    return toSnakeCase(`${tableName}_${columnName ?? propertyName}`);
  }

  override primaryKeyName(tableOrName: Table | string): string {
    return this.constraint('pk', tableOrName, []);
  }

  override uniqueConstraintName(tableOrName: Table | string, columnNames: string[]): string {
    return this.constraint('uq', tableOrName, columnNames);
  }

  override relationConstraintName(tableOrName: Table | string, columnNames: string[]): string {
    return this.constraint('rel', tableOrName, columnNames);
  }

  override foreignKeyName(tableOrName: Table | string, columnNames: string[]): string {
    return this.constraint('fk', tableOrName, columnNames);
  }

  override indexName(tableOrName: Table | string, columnNames: string[], where?: string): string {
    return this.constraint('idx', tableOrName, columnNames, where);
  }

  override defaultConstraintName(tableOrName: Table | string, columnName: string): string {
    return this.constraint('df', tableOrName, [columnName]);
  }

  override checkConstraintName(tableOrName: Table | string, expression: string): string {
    return this.constraint('chk', tableOrName, [], expression);
  }

  override exclusionConstraintName(tableOrName: Table | string, expression: string): string {
    return this.constraint('ex', tableOrName, [], expression);
  }

  private constraint(
    prefix: string,
    tableOrName: Table | string,
    columnNames: string[],
    discriminator?: string,
  ): string {
    const table = this.getTableName(tableOrName).replace(/^.*\./, '');
    const columns = [...columnNames].sort();
    let name = [prefix, table, ...columns].join('_');
    // Checks, exclusions and partial indexes are told apart by their expression.
    if (discriminator) name += `_${this.shortHash(discriminator)}`;
    if (name.length <= MAX_IDENTIFIER_LENGTH) return name;
    const suffix = this.shortHash(name);
    return `${name.slice(0, MAX_IDENTIFIER_LENGTH - suffix.length - 1)}_${suffix}`;
  }

  private shortHash(input: string): string {
    return createHash('sha256').update(input).digest('hex').slice(0, 8);
  }
}
