import { Inject, Injectable } from '@nestjs/common';
import { addDays, Money, todayInIst, toIsoDate, type IsoDate } from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import { ConflictError, NotFoundError } from '../../../kernel/errors/domain-error.js';
import type { DraftPosting } from '../../../kernel/registry/voucher-type.registry.js';
import { SYSTEM_ACCOUNT_CODES } from '../../ledger/contracts/accounts.js';
import { LEDGER_PORT, type LedgerPort } from '../../ledger/contracts/ledger.port.js';
import {
  accountIds,
  chargeDue,
  loadRegister,
  refuse,
  requireBooksYear,
  say,
  type BooksYear,
  type RegisteredAsset,
} from './register.js';

export interface PlannedLine {
  readonly asset: RegisteredAsset;
  readonly opening: Money;
  readonly depreciation: Money;
  readonly closing: Money;
}

export interface Plan {
  readonly year: BooksYear;
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly lines: readonly PlannedLine[];
  readonly total: Money;
}

/**
 * Charging depreciation to the books.
 *
 * The preview and the run are the same function, so what the owner approved is
 * what posts. The run is one entry, and undoing it is one entry (F13 AC3).
 */
@Injectable()
export class DepreciationService {
  constructor(@Inject(LEDGER_PORT) private readonly ledger: LedgerPort) {}

  async plan(tx: TenantClient, companyId: string, to: IsoDate): Promise<Plan> {
    if (to > todayInIst()) {
      refuse('to', 'That day has not come yet. Depreciation is charged for time already used.');
    }
    const year = await requireBooksYear(tx, companyId, to, 'to');
    const last = await this.lastRun(tx, companyId);
    if (last && to <= last.to) {
      refuse('to', `Depreciation is already charged up to ${say(last.to)}. Choose a later date.`);
    }

    const assets = (await loadRegister(tx, companyId)).filter((asset) => !asset.disposal);
    await this.assertEarlierYearsCharged(tx, companyId, year, assets, 'to');

    const lines = assets.flatMap((asset) => {
      const depreciation = chargeDue(asset, to);
      if (depreciation.isZero()) return [];
      const opening = asset.cost.minus(asset.posted);
      return [{ asset, opening, depreciation, closing: opening.minus(depreciation) }];
    });

    return {
      year,
      from: last && last.to >= year.startsOn ? addDays(last.to, 1) : year.startsOn,
      to,
      lines,
      total: Money.sum(lines.map((line) => line.depreciation)),
    };
  }

  async run(tx: TenantClient, companyId: string, to: IsoDate, actorId: string) {
    const plan = await this.plan(tx, companyId, to);
    if (plan.lines.length === 0) {
      refuse('to', `Nothing to charge up to ${say(to)}.`);
    }

    const account = await accountIds(tx, companyId);
    const written = (intangible: boolean) =>
      Money.sum(
        plan.lines
          .filter((line) => line.asset.category.intangible === intangible)
          .map((line) => line.depreciation),
      );
    const postings: DraftPosting[] = [
      { accountId: account(SYSTEM_ACCOUNT_CODES.depreciation), debit: plan.total.toString() },
    ];
    for (const [code, amount] of [
      [SYSTEM_ACCOUNT_CODES.accumulatedDepreciation, written(false)],
      [SYSTEM_ACCOUNT_CODES.accumulatedAmortisation, written(true)],
    ] as const) {
      if (!amount.isZero()) postings.push({ accountId: account(code), credit: amount.toString() });
    }

    const voucher = await this.ledger.post(tx, {
      actorId,
      draft: {
        kind: 'depreciation',
        companyId,
        financialYearId: plan.year.id,
        voucherDate: to,
        narration: `Depreciation, ${say(plan.from)} to ${say(to)}`,
        lines: [],
        postings,
      },
    });

    const run = await tx.depreciationRun.create({
      data: {
        companyId,
        financialYearId: plan.year.id,
        periodStart: new Date(plan.from),
        periodEnd: new Date(to),
        total: plan.total.toString(),
        voucherId: voucher.id,
        voucherDate: new Date(to),
        runBy: actorId,
      },
      select: { id: true },
    });
    await tx.depreciationLine.createMany({
      data: plan.lines.map((line) => ({
        companyId,
        runId: run.id,
        assetId: line.asset.id,
        openingValue: line.opening.toString(),
        depreciation: line.depreciation.toString(),
        closingValue: line.closing.toString(),
      })),
    });

    return { id: run.id, number: voucher.number, total: plan.total.toString(), assets: plan.lines.length };
  }

  /**
   * Latest first. An earlier run cannot be lifted out from under a later one,
   * because the later one charged only the difference.
   */
  async undo(tx: TenantClient, companyId: string, runId: string, actorId: string) {
    const run = await tx.depreciationRun.findFirst({
      where: { id: runId, companyId },
      select: {
        id: true,
        status: true,
        voucherId: true,
        periodEnd: true,
        lines: { select: { asset: { select: { name: true, disposedOn: true } } } },
      },
    });
    if (!run) throw new NotFoundError('That depreciation run');
    if (run.status !== 'posted') throw new ConflictError('That run has already been undone.');

    const last = await this.lastRun(tx, companyId);
    if (last && last.id !== run.id) {
      throw new ConflictError(`Undo the later run first: the one up to ${say(last.to)}.`);
    }
    // The sale entry used this run's figure, and would be left wrong.
    const sold = run.lines.find((line) => line.asset.disposedOn);
    if (sold) {
      throw new ConflictError(`${sold.asset.name} was sold after this run. Undo the sale first.`);
    }

    const reversal = await this.ledger.reverse(tx, {
      voucherId: run.voucherId,
      actorId,
      narration: `Depreciation up to ${say(toIsoDate(run.periodEnd))}, undone`,
    });
    await tx.depreciationRun.update({
      where: { id: run.id },
      data: {
        status: 'reversed',
        reversalVoucherId: reversal.id,
        reversalVoucherDate: new Date(reversal.voucherDate),
        reversedBy: actorId,
        reversedAt: new Date(),
      },
    });
    return { id: run.id, number: reversal.number };
  }

  async lastRun(tx: TenantClient, companyId: string): Promise<{ id: string; to: IsoDate } | null> {
    const run = await tx.depreciationRun.findFirst({
      where: { companyId, status: 'posted' },
      orderBy: { periodEnd: 'desc' },
      select: { id: true, periodEnd: true },
    });
    return run && { id: run.id, to: toIsoDate(run.periodEnd) };
  }

  /**
   * Last year's wear belongs in last year's profit. Without this, skipping a
   * year would quietly charge two years to one — so it asks for the missed year
   * first. An asset entered late, after that year was charged, is different:
   * its arrears go in now, which is where a correction belongs.
   */
  async assertEarlierYearsCharged(
    tx: TenantClient,
    companyId: string,
    year: BooksYear,
    assets: readonly RegisteredAsset[],
    path: string,
  ): Promise<void> {
    const yearEnd = addDays(year.startsOn, -1);
    const last = await this.lastRun(tx, companyId);
    if (last && last.to >= yearEnd) return;
    if (!assets.some((asset) => !chargeDue(asset, yearEnd).isZero())) return;

    const earlier = await tx.financialYear.findFirst({
      where: { companyId, endsOn: new Date(yearEnd) },
      select: { id: true },
    });
    if (earlier) {
      refuse(path, `Charge depreciation up to ${say(yearEnd)} first, so last year keeps its own share.`);
    }
  }
}
