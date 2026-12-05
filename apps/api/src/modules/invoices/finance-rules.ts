/** Payment status and profitability arithmetic (W9, W10), pure and in decimal.js. */
import type { PaymentStatus, Profitability } from '@buildflow/contracts';
import { dec, round, toFixedString } from '../../common/decimal/decimal.js';

/** Unpaid until something is paid; paid once the payments cover the gross amount. */
export function paymentStatusOf(gross: string, paid: string): PaymentStatus {
  if (dec(paid).lessThanOrEqualTo(0)) return 'unpaid';
  return dec(paid).greaterThanOrEqualTo(dec(gross)) ? 'paid' : 'partial';
}

/** What is still open on a document; never negative. */
export function outstandingOf(gross: string, paid: string): string {
  const open = dec(gross).minus(dec(paid));
  return toFixedString(open.isNegative() ? 0 : open);
}

const margin = (profit: string, contract: string): string | null =>
  dec(contract).isZero()
    ? null
    : round(dec(profit).dividedBy(dec(contract)).times(100), 1).toFixed(1);

/**
 * Estimated profit = contract − planned cost; actual profit = contract − actual cost.
 * Margins are percentages of the contract value.
 */
export function profitability(
  contractValue: string | null,
  plannedCost: string | null,
  actualCost: string,
  closed: boolean,
): Profitability {
  const estimatedProfit =
    contractValue !== null && plannedCost !== null
      ? toFixedString(dec(contractValue).minus(dec(plannedCost)))
      : null;
  const actualProfit =
    contractValue !== null ? toFixedString(dec(contractValue).minus(dec(actualCost))) : null;
  return {
    contractValue,
    plannedCost,
    actualCost,
    estimatedProfit,
    actualProfit,
    estimatedMargin:
      estimatedProfit !== null && contractValue !== null
        ? margin(estimatedProfit, contractValue)
        : null,
    actualMargin:
      actualProfit !== null && contractValue !== null ? margin(actualProfit, contractValue) : null,
    closed,
  };
}
