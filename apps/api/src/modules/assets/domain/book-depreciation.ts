import {
  addDays,
  financialYearFromStart,
  financialYearOf,
  Money,
  parseIsoDate,
  toIsoDate,
  type IsoDate,
} from '@vahi/contracts';

/**
 * Depreciation for the books: Companies Act, 2013, Schedule II.
 *
 * The whole module is one question — *how much has been written off by the end
 * of this day?* — asked of an asset that remembers nothing. A run charges the
 * answer less what earlier runs charged. That shape is deliberate: a period
 * missed, an asset entered late and a run undone all correct themselves on the
 * next run, and paise lost to rounding cannot accumulate.
 */

export interface BookAsset {
  readonly cost: Money;
  readonly residualValue: Money;
  /** Null for land. */
  readonly lifeYears: number | null;
  readonly method: 'slm' | 'wdv';
  /** Null while it is bought but not yet in use: nothing is charged. */
  readonly putToUseOn: IsoDate | null;
  /** Where the previous books had got to, at the start of `on`. */
  readonly opening?: { readonly on: IsoDate; readonly accumulated: Money } | null;
}

const DAY_MS = 86_400_000;

/** Days from one date to another, counting both. */
export const daysInclusive = (from: IsoDate, to: IsoDate): number =>
  Math.round((parseIsoDate(to).getTime() - parseIsoDate(from).getTime()) / DAY_MS) + 1;

/** The last day of an asset's useful life. */
export function lifeEndsOn(putToUseOn: IsoDate, lifeYears: number): IsoDate {
  const date = parseIsoDate(putToUseOn);
  // 29 February plus a year rolls to 1 March, and the day before is the 28th.
  date.setUTCFullYear(date.getUTCFullYear() + lifeYears);
  return addDays(toIsoDate(date), -1);
}

interface YearSlice {
  /** Share of that financial year covered, 0 to 1. A whole year is exactly 1. */
  readonly fraction: number;
}

/**
 * A span cut at each 31 March.
 *
 * Schedule II charges pro rata, and the year it is a proportion of is the
 * financial year — 366 days in one with a 29 February. Measuring in years
 * rather than in days is what makes a full year charge exactly cost ÷ life.
 */
function sliceByFinancialYear(from: IsoDate, to: IsoDate): YearSlice[] {
  const slices: YearSlice[] = [];
  let year = financialYearOf(from).startYear;
  while (financialYearFromStart(year).startsOn <= to) {
    const fy = financialYearFromStart(year);
    const start = from > fy.startsOn ? from : fy.startsOn;
    const end = to < fy.endsOn ? to : fy.endsOn;
    slices.push({ fraction: daysInclusive(start, end) / daysInclusive(fy.startsOn, fy.endsOn) });
    year += 1;
  }
  return slices;
}

const yearsBetween = (from: IsoDate, to: IsoDate): number =>
  to < from ? 0 : sliceByFinancialYear(from, to).reduce((sum, slice) => sum + slice.fraction, 0);

/**
 * The written-down-value rate that takes cost to residual over the life, to two
 * places of a per cent — 18.10% for fifteen years, 63.16% for three — which is
 * how accountants quote it and how it will be checked.
 */
export function wdvRatePercent(cost: Money, residualValue: Money, lifeYears: number): number {
  const ratio = residualValue.toDecimal().dividedBy(cost.toDecimal());
  if (ratio.lessThanOrEqualTo(0)) return 100;
  const rate = ratio.pow(1 / lifeYears).negated().plus(1).times(100);
  return Number(rate.toFixed(2));
}

/** Total written off by the end of `date`, to the paisa. */
export function accumulatedAt(asset: BookAsset, date: IsoDate): Money {
  const brought = asset.opening?.accumulated ?? Money.zero();
  if (!asset.putToUseOn || asset.lifeYears === null) return brought;

  // Charging starts when it went into use, or where the old books stopped.
  const from =
    asset.opening && asset.opening.on > asset.putToUseOn ? asset.opening.on : asset.putToUseOn;
  if (date < from) return brought;

  const depreciable = asset.cost.minus(asset.residualValue);
  if (brought.greaterThan(depreciable) || brought.equals(depreciable)) return brought;

  // The last day settles it: whatever rounding or leap years left goes now.
  if (date >= lifeEndsOn(asset.putToUseOn, asset.lifeYears)) return depreciable;

  if (asset.method === 'slm') {
    const used = from > asset.putToUseOn ? yearsBetween(asset.putToUseOn, addDays(from, -1)) : 0;
    const remaining = asset.lifeYears - used;
    if (remaining <= 0) return depreciable;
    const share = Math.min(1, yearsBetween(from, date) / remaining);
    return brought.plus(depreciable.minus(brought).times(share)).round(2);
  }

  const rate = wdvRatePercent(asset.cost, asset.residualValue, asset.lifeYears) / 100;
  let carrying = asset.cost.minus(brought);
  for (const slice of sliceByFinancialYear(from, date)) {
    carrying = carrying.minus(carrying.times(rate * slice.fraction));
  }
  const floor = asset.residualValue;
  return asset.cost.minus(carrying.lessThan(floor) ? floor : carrying).round(2);
}
