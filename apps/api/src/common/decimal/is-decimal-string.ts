import { ValidateBy, type ValidationOptions } from 'class-validator';

export interface DecimalStringOptions {
  /** Maximum digits before the decimal point. */
  integerDigits: number;
  /** Maximum digits after the decimal point. */
  scale: number;
  /** Allow a leading minus sign. Default false. */
  allowNegative?: boolean;
}

/** Ready-made limits matching the NUMERIC column types (docs/architecture.md, section 4.1). */
export const DECIMAL_LIMITS = {
  money: { integerDigits: 13, scale: 2 },
  unitPrice: { integerDigits: 11, scale: 4 },
  quantity: { integerDigits: 11, scale: 4 },
  norm: { integerDigits: 6, scale: 6 },
  percent: { integerDigits: 3, scale: 4 },
  hours: { integerDigits: 6, scale: 2 },
} as const satisfies Record<string, DecimalStringOptions>;

export function decimalStringPattern(options: DecimalStringOptions): RegExp {
  const sign = options.allowNegative ? '-?' : '';
  const fraction = options.scale > 0 ? `(\\.\\d{1,${options.scale}})?` : '';
  return new RegExp(`^${sign}\\d{1,${options.integerDigits}}${fraction}$`);
}

/**
 * Validates a decimal sent as a JSON string ("1234.50"), within the column's precision.
 * JSON numbers are rejected: they may already have lost precision in the client.
 */
export function IsDecimalString(
  options: DecimalStringOptions,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  const pattern = decimalStringPattern(options);
  return ValidateBy(
    {
      name: 'isDecimalString',
      constraints: [options],
      validator: {
        validate: (value: unknown) => typeof value === 'string' && pattern.test(value),
        defaultMessage: (args) =>
          `${args?.property ?? 'value'} must be a decimal string with at most ${options.integerDigits} ` +
          `integer and ${options.scale} fraction digits${options.allowNegative ? '' : ', not negative'}`,
      },
    },
    validationOptions,
  );
}
