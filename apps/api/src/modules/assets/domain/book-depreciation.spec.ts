import { Money } from '@vahi/contracts';
import { describe, expect, it } from 'vitest';
import { accumulatedAt, lifeEndsOn, wdvRatePercent, type BookAsset } from './book-depreciation.js';

const at = (asset: BookAsset, date: string) => accumulatedAt(asset, date).toString();
const base: BookAsset = {
  cost: Money.of('100000'),
  residualValue: Money.of('5000'),
  lifeYears: 10,
  method: 'slm',
  putToUseOn: '2025-04-01',
};

describe('books depreciation (Schedule II)', () => {
  it('charges exactly cost less residual over life for a full year, leap or not', () => {
    expect(at(base, '2026-03-31')).toBe('9500.0000');
    expect(at(base, '2027-03-31')).toBe('19000.0000');
    // FY 2027-28 has a 29 February and must not cost a day more.
    expect(at(base, '2028-03-31')).toBe('28500.0000');
  });

  it('charges by the day from the day it is in use', () => {
    // 1 October to 31 March is 182 days of 365.
    expect(at({ ...base, putToUseOn: '2025-10-01' }, '2026-03-31')).toBe('4736.9900');
    expect(at({ ...base, putToUseOn: '2025-10-01' }, '2025-09-30')).toBe('0.0000');
    expect(at({ ...base, putToUseOn: '2025-10-01' }, '2025-10-01')).toBe('26.0300');
  });

  it('stops at the residual value on the last day of the life, and stays there', () => {
    expect(lifeEndsOn('2025-10-01', 10)).toBe('2035-09-30');
    expect(at({ ...base, putToUseOn: '2025-10-01' }, '2035-09-30')).toBe('95000.0000');
    expect(at({ ...base, putToUseOn: '2025-10-01' }, '2060-03-31')).toBe('95000.0000');
  });

  it('matches the written-down-value rates everyone quotes for a 5% residual', () => {
    const rate = (years: number) => wdvRatePercent(Money.of('100'), Money.of('5'), years);
    expect(rate(3)).toBe(63.16);
    expect(rate(5)).toBe(45.07);
    expect(rate(8)).toBe(31.23);
    expect(rate(10)).toBe(25.89);
    expect(rate(15)).toBe(18.1);
  });

  it('reduces the balance each year under written-down value', () => {
    const wdv: BookAsset = { ...base, method: 'wdv' };
    expect(at(wdv, '2026-03-31')).toBe('25890.0000');
    // 25,890 + 25.89% of 74,110
    expect(at(wdv, '2027-03-31')).toBe('45077.0800');
    expect(at(wdv, '2035-03-31')).toBe('95000.0000');
  });

  it('spreads what is left over the life that is left when the old books are brought in', () => {
    // Two of ten years gone, 19,000 written off: 76,000 over eight years.
    const brought: BookAsset = {
      ...base,
      putToUseOn: '2023-04-01',
      opening: { on: '2025-04-01', accumulated: Money.of('19000') },
    };
    expect(at(brought, '2025-03-31')).toBe('19000.0000');
    expect(at(brought, '2026-03-31')).toBe('28500.0000');
    // The old books were behind; the new ones still finish on time.
    const behind = { ...brought, opening: { on: '2025-04-01', accumulated: Money.of('11000') } };
    expect(at(behind, '2026-03-31')).toBe('21500.0000');
    expect(at(behind, '2033-03-31')).toBe('95000.0000');
  });

  it('charges nothing on land, or on something still in its box', () => {
    expect(at({ ...base, lifeYears: null }, '2040-03-31')).toBe('0.0000');
    expect(at({ ...base, putToUseOn: null }, '2040-03-31')).toBe('0.0000');
  });

  it('never goes down and never passes the depreciable amount, day by day', () => {
    for (const method of ['slm', 'wdv'] as const) {
      let previous = Money.zero();
      for (let year = 2025; year < 2037; year += 1) {
        for (const day of ['06-30', '09-30', '12-31']) {
          const now = accumulatedAt({ ...base, method, putToUseOn: '2025-08-17' }, `${year}-${day}`);
          expect(now.lessThan(previous)).toBe(false);
          expect(now.greaterThan(Money.of('95000'))).toBe(false);
          previous = now;
        }
      }
      expect(previous.toString()).toBe('95000.0000');
    }
  });
});
