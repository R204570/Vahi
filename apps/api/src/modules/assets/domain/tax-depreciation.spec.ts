import { Money } from '@vahi/contracts';
import { describe, expect, it } from 'vitest';
import { ASSET_CATEGORIES } from './catalogue.js';
import { isHalfRate, taxDepreciation, type TaxAsset } from './tax-depreciation.js';

let n = 0;
const asset = (over: Partial<TaxAsset> = {}): TaxAsset => ({
  id: String((n += 1)),
  name: 'Machine',
  taxClass: 'plant',
  rate: 15,
  cost: Money.of('100000'),
  acquiredOn: '2026-05-01',
  putToUseOn: '2026-05-01',
  additionalAccepted: false,
  ...over,
});
const only = (assets: TaxAsset[], year: number) => {
  const blocks = taxDepreciation(assets, year);
  expect(blocks).toHaveLength(1);
  return blocks[0]!;
};

describe('income-tax depreciation (Income-tax Act 2025, s.33)', () => {
  it('allows half the rate under 180 days, and the full rate at 180', () => {
    // 3 October to 31 March is 180 days; the 4th is 179.
    expect(isHalfRate('2026-10-03', '2026-10-03', 2026)).toBe(false);
    expect(isHalfRate('2026-10-04', '2026-10-04', 2026)).toBe(true);
    // A leap February gives one more day.
    expect(isHalfRate('2027-10-04', '2027-10-04', 2027)).toBe(false);

    expect(only([asset()], 2026).depreciation.toString()).toBe('15000.0000');
    const late = only([asset({ acquiredOn: '2026-12-01', putToUseOn: '2026-12-01' })], 2026);
    expect(late.depreciation.toString()).toBe('7500.0000');
    expect(late.closing.toString()).toBe('92500.0000');
  });

  it('looks at the day it was used, not the day it was bought', () => {
    const boxed = asset({ acquiredOn: '2026-05-01', putToUseOn: '2027-01-10' });
    expect(only([boxed], 2026).depreciation.toString()).toBe('7500.0000');
    // Bought last year, first used this January: the half rate is for assets
    // acquired in the same year, so this gets the whole rate.
    const older = asset({ acquiredOn: '2025-12-01', putToUseOn: '2027-01-10' });
    expect(taxDepreciation([older], 2025)).toHaveLength(0);
    expect(only([older], 2026).depreciation.toString()).toBe('15000.0000');
    expect(taxDepreciation([asset({ putToUseOn: null })], 2026)).toHaveLength(0);
  });

  it('pools assets of one class and rate, and keeps other rates apart', () => {
    const blocks = taxDepreciation(
      [asset(), asset({ cost: Money.of('50000') }), asset({ rate: 40, cost: Money.of('60000') })],
      2026,
    );
    expect(blocks.map((b) => [b.label, b.depreciation.toString()])).toEqual([
      ['Plant and machinery · 15%', '22500.0000'],
      ['Plant and machinery · 40%', '24000.0000'],
    ]);
  });

  it('carries each year forward to the next', () => {
    const second = only([asset()], 2027);
    expect(second.opening.toString()).toBe('85000.0000');
    expect(second.depreciation.toString()).toBe('12750.0000');
    expect(second.closing.toString()).toBe('72250.0000');
  });

  it('takes the sale price, not the asset value, out of the block', () => {
    const sold = asset({ disposal: { on: '2027-08-01', value: Money.of('30000') } });
    const year = only([sold, asset()], 2027);
    // 1,70,000 brought forward less 30,000, at 15%.
    expect(year.opening.toString()).toBe('170000.0000');
    expect(year.depreciation.toString()).toBe('21000.0000');
    expect(year.capitalGain.isZero()).toBe(true);
  });

  it('sets a sale against the older value before this year’s late purchases', () => {
    const old = asset({ disposal: { on: '2027-08-01', value: Money.of('90000') } });
    const late = asset({ acquiredOn: '2027-12-01', putToUseOn: '2027-12-01' });
    // 85,000 + 1,00,000 − 90,000 = 95,000, all of it now half-rate.
    expect(only([old, late], 2027).depreciation.toString()).toBe('7125.0000');
  });

  it('gives a capital gain or loss and no depreciation when the block empties', () => {
    const loss = only([asset({ disposal: { on: '2027-08-01', value: Money.of('60000') } })], 2027);
    expect(loss.depreciation.isZero()).toBe(true);
    expect(loss.closing.isZero()).toBe(true);
    expect(loss.capitalGain.toString()).toBe('-25000.0000');

    const gain = asset({ disposal: { on: '2027-08-01', value: Money.of('300000') } });
    const year = only([gain, asset()], 2027);
    expect(year.capitalGain.toString()).toBe('130000.0000');
    expect(year.closing.isZero()).toBe(true);
    // And the year after starts from nothing, not from a negative.
    expect(only([gain, asset()], 2028).opening.isZero()).toBe(true);
  });

  it('adds 20% only when accepted, split 10 and 10 for a late purchase', () => {
    expect(only([asset()], 2026).additionalDepreciation.isZero()).toBe(true);
    const full = only([asset({ additionalAccepted: true })], 2026);
    expect(full.additionalDepreciation.toString()).toBe('20000.0000');
    expect(full.closing.toString()).toBe('65000.0000');

    const late = asset({ acquiredOn: '2026-12-01', putToUseOn: '2026-12-01', additionalAccepted: true });
    expect(only([late], 2026).additionalDepreciation.toString()).toBe('10000.0000');
    expect(only([late], 2027).additionalDepreciation.toString()).toBe('10000.0000');
    expect(only([late], 2028).additionalDepreciation.isZero()).toBe(true);
  });

  it('starts from the value brought in, and treats a same-year purchase as an addition', () => {
    const brought = asset({
      acquiredOn: '2023-06-01',
      putToUseOn: '2023-06-01',
      opening: { on: '2026-10-01', wdv: Money.of('61412.50') },
    });
    const thisYear = asset({ opening: { on: '2026-10-01', wdv: Money.zero() } });
    expect(taxDepreciation([brought], 2025)).toHaveLength(0);
    const year = only([brought, thisYear], 2026);
    expect(year.opening.toString()).toBe('61412.5000');
    expect(year.additionsFullRate.toString()).toBe('100000.0000');
  });

  it('has a statutory rate and life for every category, and none for land', () => {
    expect(new Set(ASSET_CATEGORIES.map((c) => c.key)).size).toBe(ASSET_CATEGORIES.length);
    for (const category of ASSET_CATEGORIES) {
      if (category.key === 'land') expect(category.tax).toBeNull();
      else expect([5, 10, 15, 25, 30, 40]).toContain(category.tax!.rate);
      expect(category.lifeYears === null).toBe(category.key === 'land' || category.intangible);
    }
  });
});
