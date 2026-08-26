import { describe, expect, it } from 'vitest';
import { Money } from './money.js';
import {
  computeDocument,
  computeLine,
  resolveSupplyType,
  type SupplyContext,
  type TaxableLine,
} from './gst.js';

const intraState: SupplyContext = {
  supplierStateCode: '27',
  placeOfSupply: '27',
  isExport: false,
};

const interState: SupplyContext = {
  supplierStateCode: '27',
  placeOfSupply: '29',
  isExport: false,
};

const line = (over: Partial<TaxableLine> = {}): TaxableLine => ({
  lineNo: 1,
  quantity: '1',
  rate: '1000',
  gstRate: '18',
  ...over,
});

describe('supply type', () => {
  it('splits within a state and does not across', () => {
    expect(resolveSupplyType(intraState)).toBe('intra_state');
    expect(resolveSupplyType(interState)).toBe('inter_state');
  });

  it('treats an export under LUT as zero-rated regardless of geography', () => {
    expect(
      resolveSupplyType({ ...intraState, isExport: true, exportType: 'with_lut' }),
    ).toBe('zero_rated');
  });

  it('treats an export with payment of tax as inter-state', () => {
    expect(
      resolveSupplyType({ ...intraState, isExport: true, exportType: 'with_payment' }),
    ).toBe('inter_state');
  });

  it('charges a composition dealer no GST', () => {
    expect(resolveSupplyType({ ...intraState, isComposition: true })).toBe('exempt');
  });
});

describe('a single line', () => {
  it('splits CGST and SGST evenly within a state', () => {
    const result = computeLine(line(), intraState);
    expect(result.taxableValue.toString()).toBe('1000.0000');
    expect(result.components).toHaveLength(2);
    expect(result.components[0]).toMatchObject({ component: 'cgst', rate: '9.0000' });
    expect(result.components[0]!.amount.toString()).toBe('90.0000');
    expect(result.components[1]!.amount.toString()).toBe('90.0000');
    expect(result.lineTotal.toString()).toBe('1180.0000');
  });

  it('charges IGST across states', () => {
    const result = computeLine(line(), interState);
    expect(result.components).toHaveLength(1);
    expect(result.components[0]).toMatchObject({ component: 'igst', rate: '18' });
    expect(result.components[0]!.amount.toString()).toBe('180.0000');
  });

  it('never loses a paisa when the tax halves unevenly', () => {
    // 18% of 1234.57 = 222.2226; each half must add back to exactly that.
    const result = computeLine(line({ rate: '1234.57' }), intraState);
    const cgst = result.components[0]!.amount;
    const sgst = result.components[1]!.amount;
    expect(cgst.plus(sgst).toString()).toBe('222.2226');
    // The allocation puts the odd unit on the first share, not into thin air.
    expect(cgst.minus(sgst).abs().unsafeToNumber()).toBeLessThanOrEqual(0.0001);
  });

  it('extracts tax from an inclusive price rather than adding on top', () => {
    // ₹1180 inclusive of 18% must yield ₹1000 taxable, not ₹1180 + ₹212.40.
    const result = computeLine(line({ rate: '1180' }), { ...intraState, isInclusive: true });
    expect(result.taxableValue.toString()).toBe('1000.0000');
    expect(result.lineTotal.toString()).toBe('1180.0000');
  });

  it('applies a percentage discount before tax', () => {
    const result = computeLine(line({ rate: '1000', discountPct: '10' }), intraState);
    expect(result.discount.toString()).toBe('100.0000');
    expect(result.taxableValue.toString()).toBe('900.0000');
    expect(result.lineTotal.toString()).toBe('1062.0000');
  });

  it('still applies the percentage when a zero flat amount is also sent', () => {
    // The regression: callers default discountAmount to the string '0', which
    // is truthy. The percentage was silently dropped and the customer was
    // charged full price — on every invoice raised through the API.
    const result = computeLine(
      line({ rate: '1000', discountPct: '10', discountAmount: '0' }),
      intraState,
    );
    expect(result.discount.toString()).toBe('100.0000');
    expect(result.taxableValue.toString()).toBe('900.0000');
  });

  it('lets an explicit flat amount override the percentage', () => {
    const result = computeLine(
      line({ rate: '1000', discountPct: '10', discountAmount: '250' }),
      intraState,
    );
    expect(result.discount.toString()).toBe('250.0000');
    expect(result.taxableValue.toString()).toBe('750.0000');
  });

  it('treats an empty discount string as no discount', () => {
    const result = computeLine(
      line({ rate: '1000', discountPct: '', discountAmount: '' }),
      intraState,
    );
    expect(result.discount.toString()).toBe('0.0000');
    expect(result.taxableValue.toString()).toBe('1000.0000');
  });

  it('adds cess on value and per unit together', () => {
    const result = computeLine(
      line({ quantity: '10', rate: '100', cessRate: '12', cessPerUnit: '5' }),
      intraState,
    );
    const cess = result.components.find((c) => c.component === 'cess');
    // 12% of 1000 = 120, plus 5 × 10 units = 50.
    expect(cess?.amount.toString()).toBe('170.0000');
  });

  it('charges nothing on a zero-rated export', () => {
    const result = computeLine(line(), {
      ...intraState,
      isExport: true,
      exportType: 'with_lut',
    });
    expect(result.components).toHaveLength(0);
    expect(result.lineTotal.toString()).toBe('1000.0000');
  });
});

describe('a whole document', () => {
  it('rounds the total to the rupee and books the difference', () => {
    const result = computeDocument([line({ rate: '1234.56' })], intraState);
    // 1234.56 + 18% = 1456.7808 → 1457, so round-off is +0.2192.
    expect(result.grandTotal.toString()).toBe('1457.0000');
    expect(result.roundOff.toString()).toBe('0.2192');

    // The invariant that matters: the journal must still balance.
    const reconstructed = result.taxableTotal
      .plus(result.taxTotal)
      .plus(result.cessTotal)
      .plus(result.roundOff);
    expect(reconstructed.toString()).toBe(result.grandTotal.toString());
  });

  it('keeps totals exact across many awkward lines', () => {
    const lines = Array.from({ length: 25 }, (_, i) =>
      line({ lineNo: i + 1, quantity: '3', rate: `${33.33 + i * 0.07}`, gstRate: '12' }),
    );
    const result = computeDocument(lines, interState);

    const sumOfLines = Money.sum(result.lines.map((l) => l.lineTotal));
    expect(sumOfLines.plus(result.roundOff).toString()).toBe(result.grandTotal.toString());
  });

  it('separates cess from tax in the totals', () => {
    const result = computeDocument(
      [line({ rate: '1000', gstRate: '28', cessRate: '15' })],
      interState,
    );
    expect(result.taxTotal.toString()).toBe('280.0000');
    expect(result.cessTotal.toString()).toBe('150.0000');
  });

  it('leaves the total unrounded when the policy says none', () => {
    const result = computeDocument([line({ rate: '1234.56' })], {
      ...intraState,
      roundingPolicy: 'none',
    });
    expect(result.roundOff.toString()).toBe('0.0000');
    expect(result.grandTotal.toString()).toBe('1456.7808');
  });
});
