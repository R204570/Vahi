import { Money } from './money.js';
import type { TaxComponent } from './ledger.js';

/**
 * GST computation. Pure: no database, no framework, no clock.
 *
 * Architecture §5 rule 3 — tax-engine depends on nothing and is called by
 * billing, purchases and gst-compliance. That is why every input it needs is a
 * parameter: the moment it reaches out for a rate, it stops being testable and
 * starts being a source of "the figures changed and nobody knows why".
 *
 * It lives in @vahi/contracts rather than in the API because the invoice editor
 * needs a live preview as the user types. The alternatives were both worse: a
 * second implementation in the browser would drift from this one, and the drift
 * would show up as a total that changed when the user pressed Save; asking the
 * server on every keystroke would make tax computation a network-latency
 * problem. Being pure is exactly what makes it portable — the API's tax-engine
 * module re-exports it, so its boundary and the dependency rules are unchanged.
 */

export interface TaxableLine {
  readonly lineNo: number;
  readonly quantity: string;
  readonly rate: string;
  readonly discountPct?: string;
  readonly discountAmount?: string;
  readonly gstRate: string;
  readonly cessRate?: string;
  readonly cessPerUnit?: string;
}

export interface SupplyContext {
  /** State code of the supplier's GSTIN. */
  readonly supplierStateCode: string;
  /** Place of supply — the state whose tax applies. */
  readonly placeOfSupply: string;
  readonly isExport: boolean;
  readonly exportType?: 'with_lut' | 'with_payment' | null;
  readonly isSez?: boolean;
  readonly isReverseCharge?: boolean;
  /** A composition dealer charges no GST and issues a bill of supply. */
  readonly isComposition?: boolean;
  /** Prices already include tax — extract rather than add. */
  readonly isInclusive?: boolean;
  readonly roundingPolicy?: 'nearest_1' | 'nearest_5p' | 'none';
}

export interface ComponentAmount {
  readonly component: TaxComponent;
  readonly rate: string;
  readonly amount: Money;
}

export interface LineTaxResult {
  readonly lineNo: number;
  readonly grossValue: Money;
  readonly discount: Money;
  readonly taxableValue: Money;
  readonly components: readonly ComponentAmount[];
  readonly lineTotal: Money;
}

export interface DocumentTaxResult {
  readonly lines: readonly LineTaxResult[];
  readonly subtotal: Money;
  readonly discountTotal: Money;
  readonly taxableTotal: Money;
  readonly taxTotal: Money;
  readonly cessTotal: Money;
  readonly roundOff: Money;
  readonly grandTotal: Money;
  /** The intra/inter decision, surfaced because users ask why it split that way. */
  readonly supplyType: 'intra_state' | 'inter_state' | 'zero_rated' | 'exempt';
}

/**
 * The intra vs inter decision. Getting this wrong is the single most common
 * cause of a rejected return, so it is one function with one rule.
 *
 * Exports and SEZ supplies are always inter-state (IGST) regardless of
 * geography — that is the statutory treatment, not an approximation.
 */
export function resolveSupplyType(context: SupplyContext): DocumentTaxResult['supplyType'] {
  if (context.isComposition) return 'exempt';
  if (context.isExport || context.isSez) {
    return context.exportType === 'with_payment' ? 'inter_state' : 'zero_rated';
  }
  return context.supplierStateCode === context.placeOfSupply ? 'intra_state' : 'inter_state';
}

/** Returns the value only when it is present and non-zero. */
function toAmount(value: string | undefined): string | null {
  if (value === undefined || value === null || value.trim() === '') return null;
  return Number(value) === 0 ? null : value;
}

export function computeLine(line: TaxableLine, context: SupplyContext): LineTaxResult {
  const quantity = line.quantity;
  const gross = Money.of(line.rate).times(quantity);

  /**
   * An explicit amount wins over a percentage, but only when it is actually an
   * amount. Testing `line.discountAmount` for truthiness looked right and was
   * not: callers send the *string* `'0'` when there is no flat discount, and
   * `'0'` is truthy, so a 5% line discount was silently dropped and the
   * customer charged full price. Compare the value, not the presence.
   */
  const flat = toAmount(line.discountAmount);
  const percentage = toAmount(line.discountPct);

  const discount = flat
    ? Money.of(flat)
    : percentage
      ? gross.percent(percentage)
      : Money.zero();

  const netOfDiscount = gross.minus(discount);
  const supplyType = resolveSupplyType(context);
  const gstRate = supplyType === 'exempt' || supplyType === 'zero_rated' ? '0' : line.gstRate;

  /**
   * Inclusive pricing: the printed rate already contains the tax, so the
   * taxable value is value × 100 / (100 + rate). Adding tax on top instead
   * would overcharge the customer by the tax on the tax.
   */
  const taxableValue = context.isInclusive
    ? netOfDiscount.times(100).dividedBy(Money.of('100').plus(Money.of(gstRate)).toDecimal()).round()
    : netOfDiscount.round();

  const components: ComponentAmount[] = [];

  if (supplyType === 'intra_state' && Number(gstRate) > 0) {
    // CGST and SGST are each half. Splitting the *total* tax rather than
    // computing each half independently keeps the two sides equal to the paisa
    // when the halved rate does not divide cleanly.
    const total = taxableValue.percent(gstRate).round();
    const [cgst, sgst] = total.allocate([1, 1]);
    const half = (Number(gstRate) / 2).toFixed(4);
    components.push(
      { component: 'cgst', rate: half, amount: cgst! },
      { component: 'sgst', rate: half, amount: sgst! },
    );
  } else if (supplyType === 'inter_state' && Number(gstRate) > 0) {
    components.push({
      component: 'igst',
      rate: gstRate,
      amount: taxableValue.percent(gstRate).round(),
    });
  }

  // Cess is charged on the taxable value, or per unit, or both.
  if (line.cessRate && Number(line.cessRate) > 0) {
    components.push({
      component: 'cess',
      rate: line.cessRate,
      amount: taxableValue.percent(line.cessRate).round(),
    });
  }
  if (line.cessPerUnit && Number(line.cessPerUnit) > 0) {
    const perUnit = Money.of(line.cessPerUnit).times(quantity).round();
    const existing = components.findIndex((c) => c.component === 'cess');
    if (existing >= 0) {
      components[existing] = {
        component: 'cess',
        rate: components[existing]!.rate,
        amount: components[existing]!.amount.plus(perUnit),
      };
    } else {
      components.push({ component: 'cess', rate: '0', amount: perUnit });
    }
  }

  const taxSum = Money.sum(components.map((c) => c.amount));

  return {
    lineNo: line.lineNo,
    grossValue: gross.round(),
    discount: discount.round(),
    taxableValue,
    components,
    lineTotal: taxableValue.plus(taxSum),
  };
}

export function computeDocument(
  lines: readonly TaxableLine[],
  context: SupplyContext,
): DocumentTaxResult {
  const results = lines.map((line) => computeLine(line, context));

  const subtotal = Money.sum(results.map((r) => r.grossValue));
  const discountTotal = Money.sum(results.map((r) => r.discount));
  const taxableTotal = Money.sum(results.map((r) => r.taxableValue));

  const cessTotal = Money.sum(
    results.flatMap((r) => r.components.filter((c) => c.component === 'cess').map((c) => c.amount)),
  );
  const taxTotal = Money.sum(
    results.flatMap((r) =>
      r.components.filter((c) => c.component !== 'cess').map((c) => c.amount),
    ),
  );

  const beforeRounding = taxableTotal.plus(taxTotal).plus(cessTotal);
  const policy = context.roundingPolicy ?? 'nearest_1';

  // Section 170 permits rounding the invoice total to the nearest rupee. The
  // difference is posted to a round-off account so the journal still balances.
  const grandTotal = policy === 'nearest_1' ? beforeRounding.roundToUnit() : beforeRounding.round();
  const roundOff = grandTotal.minus(beforeRounding);

  return {
    lines: results,
    subtotal,
    discountTotal,
    taxableTotal,
    taxTotal,
    cessTotal,
    roundOff,
    grandTotal,
    supplyType: resolveSupplyType(context),
  };
}

/**
 * Reverse charge shifts liability to the recipient: the supplier charges no
 * tax, and the recipient books both an output liability and a matching input
 * credit. The two net to nothing in cash terms but must both appear.
 */
export function isReverseChargeApplicable(context: SupplyContext): boolean {
  return context.isReverseCharge === true && !context.isExport;
}
