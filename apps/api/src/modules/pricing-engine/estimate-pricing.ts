/**
 * Cost estimate calculation: the only place where estimate amounts are calculated
 * (docs/architecture.md 2.4, ADR 0001 decision 8). Pure functions on Decimal.
 *
 * Rules (engine version `e1`):
 * - Material line: required quantity = norm × (1 + waste %) × item quantity, rounded to 4
 *   places; cost = required quantity × unit price, rounded half-up to 2 places.
 * - Labor line: hours = norm hours × item quantity (4 places); cost = hours × rate (2 places).
 * - Equipment line: usage = norm × item quantity for `per_unit`, the norm itself for
 *   `fixed` (4 places); cost = usage × rate (2 places).
 * - Item: category totals are sums of its lines (components mode) or unit cost × quantity
 *   (manual mode); the additional unit cost is always unit × quantity. Unit costs shown
 *   are total ÷ quantity (4 places).
 * - Revision: direct cost = Σ item totals. Additions apply in order; a percentage of
 *   `running_total` is taken from direct cost plus all earlier additions. Each addition is
 *   rounded to 2 places. Total cost = direct + indirect + overhead; net price = total cost
 *   + profit; VAT is rounded once on the net price.
 * - Selling amounts: the net price is shared over items in proportion to their direct
 *   cost; the rounding remainder goes on the last item (W2), so items add up exactly.
 */
import { type Decimal, type DecimalInput, dec, round, sum } from '../../common/decimal/decimal.js';
import type { AdditionBase, AdditionMethod, CostClass, PricingMode } from '@buildflow/contracts';

export const ESTIMATE_CALC_ENGINE_VERSION = 'e1';

const HUNDRED = dec(100);
const ZERO = dec(0);

export interface MaterialLineInput {
  normQty: DecimalInput;
  wastePct: DecimalInput;
  unitPrice: DecimalInput;
}
export interface LaborLineInput {
  normHours: DecimalInput;
  hourlyRate: DecimalInput;
}
export interface EquipmentLineInput {
  usageMode: 'per_unit' | 'fixed';
  usageQty: DecimalInput;
  rate: DecimalInput;
}

export interface ItemInput {
  quantity: DecimalInput;
  pricingMode: PricingMode;
  unitAdditionalCost: DecimalInput;
  /** Manual mode only. */
  unitLaborCost?: DecimalInput;
  unitMaterialCost?: DecimalInput;
  unitMachineCost?: DecimalInput;
  laborHoursPerUnit?: DecimalInput;
  /** Components mode only. */
  materials?: MaterialLineInput[];
  labor?: LaborLineInput[];
  equipment?: EquipmentLineInput[];
}

export interface CalculatedItem {
  materials: { requiredQty: Decimal; totalCost: Decimal }[];
  labor: { totalHours: Decimal; totalCost: Decimal }[];
  equipment: { usageTotal: Decimal; totalCost: Decimal }[];
  unitLaborCost: Decimal;
  unitMaterialCost: Decimal;
  unitMachineCost: Decimal;
  unitAdditionalCost: Decimal;
  totalLaborCost: Decimal;
  totalMaterialCost: Decimal;
  totalMachineCost: Decimal;
  totalAdditionalCost: Decimal;
  totalCost: Decimal;
  laborHours: Decimal;
}

export interface AdditionInput {
  costClass: CostClass;
  method: AdditionMethod;
  base: AdditionBase;
  percent?: DecimalInput | null;
  fixedAmount?: DecimalInput | null;
}

export interface CalculatedEstimate {
  items: CalculatedItem[];
  /** Same order as the input items. */
  sellingTotals: Decimal[];
  additions: Decimal[];
  materialCost: Decimal;
  laborCost: Decimal;
  equipmentCost: Decimal;
  otherDirectCost: Decimal;
  directCost: Decimal;
  indirectCost: Decimal;
  overheadCost: Decimal;
  totalCost: Decimal;
  profit: Decimal;
  netPrice: Decimal;
  vatAmount: Decimal;
  grossPrice: Decimal;
  totalLaborHours: Decimal;
}

const q4 = (d: Decimal) => round(d, 4);

/** Material needed for `quantity` units of work, waste included. */
export function requiredQuantity(
  normQty: DecimalInput,
  wastePct: DecimalInput,
  quantity: DecimalInput,
): Decimal {
  const waste = HUNDRED.plus(dec(wastePct)).dividedBy(HUNDRED);
  return q4(dec(normQty).times(waste).times(dec(quantity)));
}

export function calculateItem(item: ItemInput): CalculatedItem {
  const qty = dec(item.quantity);
  const totalAdditionalCost = round(dec(item.unitAdditionalCost).times(qty));
  let materials: CalculatedItem['materials'] = [];
  let labor: CalculatedItem['labor'] = [];
  let equipment: CalculatedItem['equipment'] = [];
  let totalMaterialCost: Decimal;
  let totalLaborCost: Decimal;
  let totalMachineCost: Decimal;
  let laborHours: Decimal;

  if (item.pricingMode === 'manual') {
    totalMaterialCost = round(dec(item.unitMaterialCost ?? 0).times(qty));
    totalLaborCost = round(dec(item.unitLaborCost ?? 0).times(qty));
    totalMachineCost = round(dec(item.unitMachineCost ?? 0).times(qty));
    laborHours = q4(dec(item.laborHoursPerUnit ?? 0).times(qty));
  } else {
    materials = (item.materials ?? []).map((m) => {
      const requiredQty = requiredQuantity(m.normQty, m.wastePct, qty);
      return { requiredQty, totalCost: round(requiredQty.times(dec(m.unitPrice))) };
    });
    labor = (item.labor ?? []).map((l) => {
      const totalHours = q4(dec(l.normHours).times(qty));
      return { totalHours, totalCost: round(totalHours.times(dec(l.hourlyRate))) };
    });
    equipment = (item.equipment ?? []).map((e) => {
      const usageTotal = q4(
        e.usageMode === 'per_unit' ? dec(e.usageQty).times(qty) : dec(e.usageQty),
      );
      return { usageTotal, totalCost: round(usageTotal.times(dec(e.rate))) };
    });
    totalMaterialCost = sum(materials.map((m) => m.totalCost));
    totalLaborCost = sum(labor.map((l) => l.totalCost));
    totalMachineCost = sum(equipment.map((e) => e.totalCost));
    laborHours = sum(labor.map((l) => l.totalHours));
  }

  const perUnit = (total: Decimal) => q4(total.dividedBy(qty));
  return {
    materials,
    labor,
    equipment,
    unitLaborCost: perUnit(totalLaborCost),
    unitMaterialCost: perUnit(totalMaterialCost),
    unitMachineCost: perUnit(totalMachineCost),
    // Entered, not derived: keeps the user's figure exactly.
    unitAdditionalCost: q4(dec(item.unitAdditionalCost)),
    totalLaborCost,
    totalMaterialCost,
    totalMachineCost,
    totalAdditionalCost,
    totalCost: totalLaborCost
      .plus(totalMaterialCost)
      .plus(totalMachineCost)
      .plus(totalAdditionalCost),
    laborHours,
  };
}

/** Shares `amount` over `weights` in proportion; the rounding remainder goes on the last one. */
export function allocateToLast(amount: Decimal, weights: Decimal[]): Decimal[] {
  if (weights.length === 0) return [];
  const total = sum(weights);
  if (total.isZero()) {
    // Nothing to weigh by (e.g. only fixed additions): everything sits on the last item.
    return weights.map((_, i) => (i === weights.length - 1 ? amount : ZERO));
  }
  const shares = weights.map((w) => round(amount.times(w).dividedBy(total)));
  const last = shares.length - 1;
  shares[last] = shares[last]!.plus(amount.minus(sum(shares)));
  return shares;
}

export function calculateEstimate(
  items: ItemInput[],
  additions: AdditionInput[],
  vatRatePercent: DecimalInput,
): CalculatedEstimate {
  const calculated = items.map(calculateItem);
  const materialCost = sum(calculated.map((i) => i.totalMaterialCost));
  const laborCost = sum(calculated.map((i) => i.totalLaborCost));
  const equipmentCost = sum(calculated.map((i) => i.totalMachineCost));
  const otherDirectCost = sum(calculated.map((i) => i.totalAdditionalCost));
  const directCost = materialCost.plus(laborCost).plus(equipmentCost).plus(otherDirectCost);

  const bases: Record<Exclude<AdditionBase, 'running_total'>, Decimal> = {
    direct: directCost,
    material: materialCost,
    labor: laborCost,
    equipment: equipmentCost,
  };
  let running = directCost;
  const classes: Record<CostClass, Decimal> = { indirect: ZERO, overhead: ZERO, profit: ZERO };
  const amounts = additions.map((a) => {
    const amount =
      a.method === 'fixed'
        ? round(dec(a.fixedAmount ?? 0))
        : round(
            (a.base === 'running_total' ? running : bases[a.base])
              .times(dec(a.percent ?? 0))
              .dividedBy(HUNDRED),
          );
    running = running.plus(amount);
    classes[a.costClass] = classes[a.costClass].plus(amount);
    return amount;
  });

  const totalCost = directCost.plus(classes.indirect).plus(classes.overhead);
  const netPrice = totalCost.plus(classes.profit);
  const vatAmount = round(netPrice.times(dec(vatRatePercent)).dividedBy(HUNDRED));
  return {
    items: calculated,
    sellingTotals: allocateToLast(
      netPrice,
      calculated.map((i) => i.totalCost),
    ),
    additions: amounts,
    materialCost,
    laborCost,
    equipmentCost,
    otherDirectCost,
    directCost,
    indirectCost: classes.indirect,
    overheadCost: classes.overhead,
    totalCost,
    profit: classes.profit,
    netPrice,
    vatAmount,
    grossPrice: netPrice.plus(vatAmount),
    totalLaborHours: sum(calculated.map((i) => i.laborHours)),
  };
}
