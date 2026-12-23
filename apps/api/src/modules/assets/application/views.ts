import {
  addDays,
  financialYearFromStart,
  financialYearOf,
  Money,
  type IsoDate,
} from '@vahi/contracts';
import { accumulatedAt, lifeEndsOn, wdvRatePercent } from '../domain/book-depreciation.js';
import { isHalfRate, taxDepreciation, type TaxBlockYear } from '../domain/tax-depreciation.js';
import { toTaxAssets, type RegisteredAsset } from './register.js';

/** What the screens read. Money leaves as strings, dates as calendar dates. */

export function assetSummary(asset: RegisteredAsset) {
  const { disposal } = asset;
  const written = asset.posted.plus(disposal?.depreciation ?? Money.zero());
  const carrying = asset.cost.minus(written);
  return {
    id: asset.id,
    code: asset.code,
    name: asset.name,
    identifier: asset.row.identifier,
    category: asset.category.key,
    categoryName: asset.category.name,
    acquiredOn: asset.acquiredOn,
    putToUseOn: asset.putToUseOn,
    cost: asset.cost.toString(),
    writtenOff: written.toString(),
    // Sold: there is nothing left in the books to have a value.
    bookValue: disposal ? '0' : carrying.toString(),
    status: disposal
      ? disposal.value.isZero()
        ? ('scrapped' as const)
        : ('sold' as const)
      : asset.category.tax === null || asset.putToUseOn
        ? ('in_use' as const)
        : ('not_in_use' as const),
    disposal: disposal && {
      on: disposal.on,
      value: disposal.value.toString(),
      bookValue: carrying.toString(),
      gain: disposal.value.minus(carrying).toString(),
      reference: asset.row.disposalReference,
      number: asset.row.disposalVoucher?.number ?? null,
    },
  };
}

export function assetDetail(asset: RegisteredAsset) {
  const { category, row } = asset;
  const additional = category.additionalEligible && !asset.opening && asset.putToUseOn;
  const half =
    asset.putToUseOn !== null &&
    isHalfRate(asset.acquiredOn, asset.putToUseOn, financialYearOf(asset.putToUseOn).startYear);

  return {
    ...assetSummary(asset),
    residualValue: asset.residualValue.toString(),
    lifeYears: asset.lifeYears,
    statutoryLifeYears: category.lifeYears,
    method: asset.method,
    wdvRate:
      asset.method === 'wdv' && asset.lifeYears
        ? wdvRatePercent(asset.cost, asset.residualValue, asset.lifeYears)
        : null,
    lifeEndsOn:
      asset.putToUseOn && asset.lifeYears ? lifeEndsOn(asset.putToUseOn, asset.lifeYears) : null,
    taxRate: category.tax?.rate ?? null,
    halfRateFirstYear: half,
    source: row.source,
    sourceVoucher: row.sourceVoucher && {
      id: row.sourceVoucher.id,
      number: row.sourceVoucher.number,
      reference: row.sourceVoucher.reference,
    },
    openingAccumulated: asset.opening?.accumulated.toString() ?? null,
    openingTaxValue: row.openingTaxWdv?.toString() ?? null,
    charges: asset.charges.map((c) => ({ from: c.from, to: c.to, amount: c.amount.toString() })),
    schedule: asset.disposal ? [] : schedule(asset),
    // F13 AC4: offered with its figures, never applied by itself.
    additional: additional
      ? {
          accepted: row.additionalAcceptedAt !== null,
          firstYear: asset.cost.percent(half ? 10 : 20).toString(),
          secondYear: half ? asset.cost.percent(10).toString() : null,
        }
      : null,
  };
}

/** Year by year to the end of its life: what the books will charge, and leave. */
function schedule(asset: RegisteredAsset) {
  if (!asset.putToUseOn || !asset.lifeYears) return [];
  const start = asset.opening?.on ?? asset.putToUseOn;
  const last = financialYearOf(lifeEndsOn(asset.putToUseOn, asset.lifeYears)).startYear;
  const rows = [];
  let before = asset.opening?.accumulated ?? Money.zero();
  for (let year = financialYearOf(start).startYear; year <= last; year += 1) {
    const fy = financialYearFromStart(year);
    const after = accumulatedAt(asset, fy.endsOn);
    if (after.equals(before)) continue;
    rows.push({
      year: fy.label,
      opening: asset.cost.minus(before).toString(),
      depreciation: after.minus(before).toString(),
      closing: asset.cost.minus(after).toString(),
    });
    before = after;
  }
  return rows;
}

/** What the books charge an asset over one financial year, posted or not. */
export function booksChargeForYear(asset: RegisteredAsset, startYear: number): Money {
  const fy = financialYearFromStart(startYear);
  const { disposal } = asset;
  if (disposal && disposal.on < fy.startsOn) return Money.zero();
  const end: IsoDate = disposal && disposal.on < fy.endsOn ? disposal.on : fy.endsOn;
  return accumulatedAt(asset, end).minus(accumulatedAt(asset, addDays(fy.startsOn, -1)));
}

export function taxYear(assets: readonly RegisteredAsset[], startYear: number) {
  const blocks = taxDepreciation(toTaxAssets(assets), startYear);
  const sum = (pick: (block: TaxBlockYear) => Money) => Money.sum(blocks.map(pick));
  const tax = sum((b) => b.depreciation).plus(sum((b) => b.additionalDepreciation));
  const books = Money.sum(assets.map((asset) => booksChargeForYear(asset, startYear)));

  return {
    startYear,
    label: financialYearFromStart(startYear).label,
    blocks: blocks.map((b) => ({
      key: b.key,
      label: b.label,
      rate: b.rate,
      opening: b.opening.toString(),
      additionsFullRate: b.additionsFullRate.toString(),
      additionsHalfRate: b.additionsHalfRate.toString(),
      deductions: b.deductions.toString(),
      depreciation: b.depreciation.toString(),
      additionalDepreciation: b.additionalDepreciation.toString(),
      closing: b.closing.toString(),
      capitalGain: b.capitalGain.toString(),
    })),
    // F13 AC1: the two side by side. Only the books figure is ever posted.
    tax: tax.toString(),
    books: books.toString(),
    difference: tax.minus(books).toString(),
  };
}
