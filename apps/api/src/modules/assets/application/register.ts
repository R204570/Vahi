import { financialYearOf, Money, toIsoDate, type IsoDate } from '@vahi/contracts';
import type { Prisma } from '../../../../generated/prisma/index.js';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import { NotFoundError, ValidationError } from '../../../kernel/errors/domain-error.js';
import { accumulatedAt, type BookAsset } from '../domain/book-depreciation.js';
import { requireCategory, type AssetCategory } from '../domain/catalogue.js';
import type { TaxAsset } from '../domain/tax-depreciation.js';

/**
 * Reading the register.
 *
 * One loader for the list, the runs and both reports, so there is a single
 * answer to "what has been written off this asset": what it came with, plus the
 * lines of every run that still stands, plus what its own sale charged.
 */

const SELECT = {
  id: true,
  code: true,
  name: true,
  identifier: true,
  category: true,
  acquiredOn: true,
  putToUseOn: true,
  cost: true,
  residualValue: true,
  lifeYears: true,
  method: true,
  source: true,
  sourceVoucherId: true,
  openingOn: true,
  openingAccumulated: true,
  openingTaxWdv: true,
  additionalAcceptedAt: true,
  disposedOn: true,
  disposalValue: true,
  disposalDepreciation: true,
  disposalReference: true,
  disposalVoucherId: true,
  sourceVoucher: { select: { id: true, number: true, reference: true, kind: true } },
  disposalVoucher: { select: { id: true, number: true } },
  lines: {
    where: { run: { status: 'posted' } },
    select: { depreciation: true, run: { select: { id: true, periodStart: true, periodEnd: true } } },
    orderBy: { run: { periodEnd: 'asc' } },
  },
} satisfies Prisma.AssetSelect;

type Row = Prisma.AssetGetPayload<{ select: typeof SELECT }>;

export interface Charge {
  readonly runId: string;
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly amount: Money;
}

export interface RegisteredAsset extends BookAsset {
  readonly row: Row;
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly category: AssetCategory;
  readonly acquiredOn: IsoDate;
  /** The day it entered these books: bought, or brought in. */
  readonly enteredOn: IsoDate;
  readonly charges: readonly Charge[];
  /** Written off in the ledger so far, before any sale. */
  readonly posted: Money;
  readonly disposal: { on: IsoDate; value: Money; depreciation: Money } | null;
}

const day = (value: Date): IsoDate => toIsoDate(value);
const money = (value: { toString(): string }): Money => Money.of(value.toString());

export async function loadRegister(tx: TenantClient, companyId: string): Promise<RegisteredAsset[]> {
  const rows = await tx.asset.findMany({
    where: { companyId, removedAt: null },
    select: SELECT,
    orderBy: { code: 'asc' },
  });
  return rows.map(toAsset);
}

export async function loadAsset(
  tx: TenantClient,
  companyId: string,
  id: string,
): Promise<RegisteredAsset> {
  const row = await tx.asset.findFirst({ where: { id, companyId, removedAt: null }, select: SELECT });
  if (!row) throw new NotFoundError('That asset');
  return toAsset(row);
}

function toAsset(row: Row): RegisteredAsset {
  const charges = row.lines.map((line) => ({
    runId: line.run.id,
    from: day(line.run.periodStart),
    to: day(line.run.periodEnd),
    amount: money(line.depreciation),
  }));
  const accumulated = money(row.openingAccumulated);

  return {
    row,
    id: row.id,
    code: row.code,
    name: row.name,
    category: requireCategory(row.category),
    acquiredOn: day(row.acquiredOn),
    enteredOn: day(row.openingOn ?? row.acquiredOn),
    putToUseOn: row.putToUseOn ? day(row.putToUseOn) : null,
    cost: money(row.cost),
    residualValue: money(row.residualValue),
    lifeYears: row.lifeYears,
    method: row.method as 'slm' | 'wdv',
    opening: row.openingOn ? { on: day(row.openingOn), accumulated } : null,
    charges,
    posted: accumulated.plus(Money.sum(charges.map((c) => c.amount))),
    disposal: row.disposedOn
      ? {
          on: day(row.disposedOn),
          value: money(row.disposalValue!),
          depreciation: money(row.disposalDepreciation!),
        }
      : null,
  };
}

/** What the books should have charged by `date`, less what they have. */
export function chargeDue(asset: RegisteredAsset, date: IsoDate): Money {
  const due = accumulatedAt(asset, date).minus(asset.posted);
  return due.isPositive() ? due : Money.zero();
}

export function toTaxAssets(assets: readonly RegisteredAsset[]): TaxAsset[] {
  return assets.flatMap((asset) => {
    const { tax } = asset.category;
    if (!tax) return [];
    return [
      {
        id: asset.id,
        name: asset.name,
        taxClass: tax.taxClass,
        rate: tax.rate,
        cost: asset.cost,
        acquiredOn: asset.acquiredOn,
        putToUseOn: asset.putToUseOn,
        opening: asset.opening
          ? { on: asset.opening.on, wdv: money(asset.row.openingTaxWdv ?? 0) }
          : null,
        disposal: asset.disposal,
        additionalAccepted: asset.row.additionalAcceptedAt !== null,
      },
    ];
  });
}

export interface BooksYear {
  readonly id: string;
  readonly label: string;
  readonly startsOn: IsoDate;
  readonly endsOn: IsoDate;
}

export async function requireBooksYear(
  tx: TenantClient,
  companyId: string,
  date: IsoDate,
  path: string,
): Promise<BooksYear> {
  const at = new Date(date);
  const year = await tx.financialYear.findFirst({
    where: { companyId, startsOn: { lte: at }, endsOn: { gte: at } },
    select: { id: true, label: true, startsOn: true, endsOn: true },
  });
  if (!year) {
    const message = `These books have no ${financialYearOf(date).label}. Choose a later date.`;
    throw new ValidationError(message, { [path]: [message] });
  }
  return { id: year.id, label: year.label, startsOn: day(year.startsOn), endsOn: day(year.endsOn) };
}

/** System accounts by code, for the postings this module writes. */
export async function accountIds(tx: TenantClient, companyId: string): Promise<(code: string) => string> {
  const rows = await tx.ledgerAccount.findMany({
    where: { companyId, archivedAt: null },
    select: { id: true, code: true },
  });
  const byCode = new Map(rows.map((row) => [row.code, row.id]));
  return (code) => {
    const id = byCode.get(code);
    if (!id) throw new NotFoundError(`System account ${code}`);
    return id;
  };
}

/** A field-level refusal, in the shape the form shows beside the field. */
export function refuse(path: string, message: string): never {
  throw new ValidationError(message, { [path]: [message] });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 31 Mar 2027: for messages and narrations, which people read. */
export const say = (date: IsoDate): string => {
  const [year, month, dayOfMonth] = date.split('-');
  return `${Number(dayOfMonth)} ${MONTHS[Number(month) - 1]} ${year}`;
};
