import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';

export interface SequenceSpec {
  /** Document type, e.g. 'quotation'. */
  key: string;
  /** Printed prefix, e.g. 'AJ'. */
  prefix: string;
  /** Digits of the running number (default 4: AJ-2026-0012). */
  padding?: number;
}

/** Formats a document number: `AJ-2026-0012`. */
export function formatNumber(
  prefix: string,
  period: string,
  value: number,
  padding: number,
): string {
  return `${prefix}-${period}-${String(value).padStart(padding, '0')}`;
}

/**
 * Human-readable, gap-free-per-transaction document numbers, restarting each year.
 * Call inside the transaction that creates the document: the counter row stays locked
 * until commit, so two concurrent documents never get the same number, and a rolled-back
 * document gives its number back.
 */
@Injectable()
export class NumberingService {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  async next(spec: SequenceSpec, date = new Date()): Promise<string> {
    const period = String(date.getFullYear());
    const padding = spec.padding ?? 4;
    const [row] = await this.txHost.tx.query<{ value: number; prefix: string; padding: number }[]>(
      `INSERT INTO number_sequences (key, period, prefix, next_value, padding)
       VALUES ($1, $2, $3, 2, $4)
       ON CONFLICT (key, period) DO UPDATE SET next_value = number_sequences.next_value + 1
       RETURNING next_value - 1 AS value, prefix, padding`,
      [spec.key, period, spec.prefix, padding],
    );
    if (!row) throw new Error(`Numbering failed for ${spec.key}`);
    return formatNumber(row.prefix, period, row.value, row.padding);
  }
}
