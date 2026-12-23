import {
  financialYearFromStart,
  financialYearOf,
  Money,
  type IsoDate,
} from '@vahi/contracts';
import { daysInclusive } from './book-depreciation.js';
import { taxBlockLabel, type TaxClass } from './catalogue.js';

/**
 * Depreciation for income tax: Income-tax Act, 2025, s.33.
 *
 * Nothing like the books. Assets lose their identity on the way in: everything
 * of one class at one rate is a single pool, a sale takes its *price* out of the
 * pool rather than the asset's own value, and there is no profit on sale unless
 * the pool empties or goes negative. So this never asks what an asset is worth —
 * only what its block is.
 */

export interface TaxAsset {
  readonly id: string;
  readonly name: string;
  readonly taxClass: TaxClass;
  readonly rate: number;
  readonly cost: Money;
  readonly acquiredOn: IsoDate;
  readonly putToUseOn: IsoDate | null;
  /** Its share of the block on the 1 April of the year the books opened. */
  readonly opening?: { readonly on: IsoDate; readonly wdv: Money } | null;
  readonly disposal?: { readonly on: IsoDate; readonly value: Money } | null;
  /** s.33(8), accepted by a person. Never inferred. */
  readonly additionalAccepted: boolean;
}

export interface TaxBlockYear {
  readonly key: string;
  readonly label: string;
  readonly taxClass: TaxClass;
  readonly rate: number;
  readonly opening: Money;
  /** In use for 180 days or more, or bought in an earlier year. */
  readonly additionsFullRate: Money;
  /** Bought this year and used for fewer than 180 days: half the rate. */
  readonly additionsHalfRate: Money;
  readonly deductions: Money;
  readonly depreciation: Money;
  readonly additionalDepreciation: Money;
  readonly closing: Money;
  /**
   * What the sale made over the whole block (or lost, when the block emptied).
   * Taxed as a short-term capital gain, not through depreciation.
   */
  readonly capitalGain: Money;
}

/** s.33(4): fewer days than this in the year means half the rate. */
export const FULL_RATE_DAYS = 180;
const ADDITIONAL_PERCENT = 20;

const startYearOf = (date: IsoDate): number => financialYearOf(date).startYear;

/** Bought and first used in this year, for fewer than 180 days of it. */
export function isHalfRate(acquiredOn: IsoDate, putToUseOn: IsoDate, startYear: number): boolean {
  return (
    startYearOf(acquiredOn) === startYear &&
    daysInclusive(putToUseOn, financialYearFromStart(startYear).endsOn) < FULL_RATE_DAYS
  );
}

/** Every block, for the financial year starting in `startYear`. */
export function taxDepreciation(assets: readonly TaxAsset[], startYear: number): TaxBlockYear[] {
  const blocks = new Map<string, TaxAsset[]>();
  for (const asset of assets) {
    const key = `${asset.taxClass}:${asset.rate}`;
    blocks.set(key, [...(blocks.get(key) ?? []), asset]);
  }

  return [...blocks.entries()]
    .flatMap(([key, members]) => blockYear(key, members, startYear) ?? [])
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The year an asset joins its block, and whether it was brought in or bought. */
function entryOf(asset: TaxAsset): { year: number; brought: boolean } | null {
  // The deduction is for assets *used* in the business, so one still in its box
  // waits outside the block until the year it is first used.
  if (!asset.putToUseOn) return null;
  if (asset.opening) {
    const booksYear = startYearOf(asset.opening.on);
    // In use before that 1 April: its value then is what it brings. Bought
    // later in the same year, it is an addition like any other.
    if (startYearOf(asset.putToUseOn) < booksYear) return { year: booksYear, brought: true };
  }
  return { year: startYearOf(asset.putToUseOn), brought: false };
}

function blockYear(
  key: string,
  members: readonly TaxAsset[],
  startYear: number,
): TaxBlockYear | null {
  const entered = members.flatMap((asset) => {
    const entry = entryOf(asset);
    return entry && entry.year <= startYear ? [{ asset, entry }] : [];
  });
  if (entered.length === 0) return null;

  const { taxClass, rate } = entered[0]!.asset;
  const zero = Money.zero();
  const first = Math.min(...entered.map(({ entry }) => entry.year));

  let result: TaxBlockYear | null = null;
  // Rolled forward from the beginning each time, so a correction to an old
  // asset flows through every later year without anything to recalculate.
  for (let year = first; year <= startYear; year += 1) {
    const present = entered.filter(({ entry }) => entry.year <= year);
    const joining = present.filter(({ entry }) => entry.year === year);
    const added = joining.filter(({ entry }) => !entry.brought).map(({ asset }) => asset);
    const half = added.filter((a) => isHalfRate(a.acquiredOn, a.putToUseOn!, year));
    const full = added.filter((a) => !half.includes(a));
    const sold = present.filter(({ asset }) => asset.disposal && startYearOf(asset.disposal.on) === year);
    const held = present.filter(({ asset }) => !asset.disposal || startYearOf(asset.disposal.on) > year);

    const opening: Money = (result?.closing ?? zero).plus(
      Money.sum(joining.filter(({ entry }) => entry.brought).map(({ asset }) => asset.opening!.wdv)),
    );
    const additionsFullRate = Money.sum(full.map((a) => a.cost));
    const additionsHalfRate = Money.sum(half.map((a) => a.cost));
    const deductions = Money.sum(sold.map(({ asset }) => asset.disposal!.value));

    const value = opening.plus(additionsFullRate).plus(additionsHalfRate).minus(deductions);
    const emptied = sold.length > 0 && held.length === 0;

    let depreciation = zero;
    let additional = zero;
    let capitalGain = zero;
    let closing = value;

    if (emptied || value.isNegative()) {
      // Nothing left to depreciate: the difference is a capital gain or loss.
      capitalGain = value.negated();
      closing = zero;
    } else {
      // Sale proceeds come off the older part first, so the half-rate part is
      // whatever of this year's late purchases the block can still hold.
      const atHalf = additionsHalfRate.greaterThan(value) ? value : additionsHalfRate;
      const atFull = value.minus(atHalf);
      depreciation = atFull.percent(rate).plus(atHalf.percent(rate / 2)).round(2);

      const claimed = held
        .filter(({ asset }) => asset.additionalAccepted)
        .map(({ asset, entry }) => {
          const isHalf = isHalfRate(asset.acquiredOn, asset.putToUseOn!, entry.year);
          // s.33(9): 20% at once, or 10% now and 10% the year after.
          if (entry.year === year) return asset.cost.percent(isHalf ? ADDITIONAL_PERCENT / 2 : ADDITIONAL_PERCENT);
          if (entry.year === year - 1 && isHalf) return asset.cost.percent(ADDITIONAL_PERCENT / 2);
          return zero;
        });
      const room = value.minus(depreciation);
      const wanted = Money.sum(claimed).round(2);
      additional = wanted.greaterThan(room) ? room : wanted;
      closing = room.minus(additional);
    }

    result = {
      key,
      label: taxBlockLabel(taxClass, rate),
      taxClass,
      rate,
      opening,
      additionsFullRate,
      additionsHalfRate,
      deductions,
      depreciation,
      additionalDepreciation: additional,
      closing,
      capitalGain,
    };
  }
  return result;
}
