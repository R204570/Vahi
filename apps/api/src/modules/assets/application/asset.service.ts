import { Inject, Injectable } from '@nestjs/common';
import {
  financialYearOf,
  Money,
  todayInIst,
  toIsoDate,
  type IsoDate,
} from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import { ConflictError } from '../../../kernel/errors/domain-error.js';
import type { DraftPosting } from '../../../kernel/registry/voucher-type.registry.js';
import { SYSTEM_ACCOUNT_CODES } from '../../ledger/contracts/accounts.js';
import { LEDGER_PORT, type LedgerPort } from '../../ledger/contracts/ledger.port.js';
import { accumulatedAt } from '../domain/book-depreciation.js';
import { findCategory, RESIDUAL_PERCENT, type AssetCategory } from '../domain/catalogue.js';
import { DepreciationService } from './depreciation.service.js';
import { accountIds, loadAsset, refuse, requireBooksYear, say } from './register.js';

export interface AssetInput {
  readonly name: string;
  readonly identifier: string | null;
  readonly category: string;
  readonly acquiredOn: IsoDate;
  readonly putToUseOn: IsoDate | null;
  readonly cost: string;
  readonly residualValue: string | null;
  readonly lifeYears: number | null;
  readonly method: 'slm' | 'wdv';
  readonly source:
    | { readonly kind: 'bill'; readonly lineId: string }
    | { readonly kind: 'direct'; readonly accountId: string }
    | { readonly kind: 'opening'; readonly accumulated: string; readonly taxValue: string | null };
}

export interface DisposalInput {
  readonly on: IsoDate;
  readonly value: string;
  readonly reference: string | null;
  readonly proceeds:
    | { readonly kind: 'account'; readonly accountId: string }
    | { readonly kind: 'invoice'; readonly voucherId: string }
    | null;
}

export interface BillLine {
  readonly id: string;
  readonly description: string;
  readonly quantity: string;
  readonly accountCode: string;
  readonly account: string;
  readonly cost: string;
  readonly remaining: string;
  readonly bill: { id: string; number: string | null; reference: string | null; date: string; supplier: string | null };
}

/** Buying, selling and correcting. Every change posts through the ledger port. */
@Injectable()
export class AssetService {
  constructor(
    @Inject(LEDGER_PORT) private readonly ledger: LedgerPort,
    private readonly depreciation: DepreciationService,
  ) {}

  async create(tx: TenantClient, companyId: string, input: AssetInput, actorId: string) {
    const category = findCategory(input.category);
    if (!category) refuse('category', 'Choose what kind of asset this is.');

    const terms = this.terms(input, category);
    const today = todayInIst();
    if (input.acquiredOn > today) refuse('acquiredOn', 'That day has not come yet.');
    if (input.putToUseOn && input.putToUseOn > today) {
      refuse('putToUseOn', 'Leave this empty until it is in use. You can add the date then.');
    }
    if (input.putToUseOn && input.putToUseOn < input.acquiredOn) {
      refuse('putToUseOn', 'It cannot be in use before you had it.');
    }

    const origin =
      input.source.kind === 'bill'
        ? await this.fromBill(tx, companyId, input, category, input.source.lineId)
        : input.source.kind === 'direct'
          ? await this.boughtDirectly(tx, companyId, input, category, input.source.accountId, actorId)
          : await this.broughtIn(tx, companyId, input, category, terms.residual, input.source, actorId);

    const [allocated] = await tx.$queryRaw<Array<{ allocate_code: string }>>`
      SELECT masters.allocate_code(${companyId}::uuid, 'asset', 'FA-', 4)`;

    return tx.asset.create({
      data: {
        companyId,
        code: allocated!.allocate_code,
        name: input.name,
        identifier: input.identifier,
        category: category.key,
        acquiredOn: new Date(input.acquiredOn),
        putToUseOn: input.putToUseOn ? new Date(input.putToUseOn) : null,
        cost: input.cost,
        residualValue: terms.residual.toString(),
        lifeYears: terms.lifeYears,
        method: input.method,
        createdBy: actorId,
        ...origin,
      },
      select: { id: true, code: true },
    });
  }

  /** Cost, residual and life, defaulted from the law and then checked. */
  private terms(input: AssetInput, category: AssetCategory) {
    const cost = Money.of(input.cost);
    if (!cost.isPositive()) refuse('cost', 'Enter what it cost.');
    if (!category.tax) return { residual: Money.zero(), lifeYears: null };

    const residual = input.residualValue
      ? Money.of(input.residualValue)
      : category.intangible
        ? Money.zero()
        : cost.percent(RESIDUAL_PERCENT).round(2);
    if (!residual.lessThan(cost)) refuse('residualValue', 'This must be less than the cost.');
    if (input.method === 'wdv' && residual.isZero()) {
      refuse('residualValue', 'Reducing balance needs a value left at the end. Enter one, or use equal amounts.');
    }

    const lifeYears = input.lifeYears ?? category.lifeYears;
    if (!lifeYears) refuse('lifeYears', 'The law sets no life for this. Enter how many years you will use it.');
    return { residual, lifeYears };
  }

  /** The bill already posted the cost and the credit; this only names the thing. */
  private async fromBill(
    tx: TenantClient,
    companyId: string,
    input: AssetInput,
    category: AssetCategory,
    lineId: string,
  ) {
    const line = (await this.billLines(tx, companyId)).find((candidate) => candidate.id === lineId);
    if (!line) refuse('source', 'That bill line has nothing left to add. Choose another.');
    if (line.accountCode !== category.accountCode) {
      refuse('category', `The bill booked this to ${line.account}. Choose a matching kind.`);
    }
    if (Money.of(input.cost).greaterThan(Money.of(line.remaining))) {
      refuse('cost', `Only ₹${Money.of(line.remaining).round(2).toDecimal().toFixed(2)} of that bill line is left.`);
    }
    if (input.acquiredOn !== line.bill.date) {
      refuse('acquiredOn', `The bill is dated ${say(line.bill.date)}, so that is when you bought it.`);
    }
    return {
      source: 'bill',
      sourceLineId: line.id,
      sourceVoucherId: line.bill.id,
      sourceVoucherDate: new Date(line.bill.date),
    };
  }

  private async boughtDirectly(
    tx: TenantClient,
    companyId: string,
    input: AssetInput,
    category: AssetCategory,
    accountId: string,
    actorId: string,
  ) {
    const paidFrom = await tx.ledgerAccount.findFirst({
      where: {
        id: accountId,
        companyId,
        archivedAt: null,
        OR: [{ accountKind: { in: ['cash', 'bank'] } }, { code: SYSTEM_ACCOUNT_CODES.capital }],
      },
      select: { id: true },
    });
    if (!paidFrom) refuse('source', 'Choose the cash or bank account that paid for it.');

    const year = await requireBooksYear(tx, companyId, input.acquiredOn, 'acquiredOn');
    const account = await accountIds(tx, companyId);
    const voucher = await this.ledger.post(tx, {
      actorId,
      draft: {
        kind: 'journal',
        companyId,
        financialYearId: year.id,
        voucherDate: input.acquiredOn,
        narration: `Bought ${input.name}`,
        lines: [],
        postings: [
          { accountId: account(category.accountCode), debit: input.cost },
          { accountId: paidFrom.id, credit: input.cost },
        ],
      },
    });
    return {
      source: 'direct',
      sourceVoucherId: voucher.id,
      sourceVoucherDate: new Date(voucher.voucherDate),
    };
  }

  /** Owned before these books began: cost and wear come in together. */
  private async broughtIn(
    tx: TenantClient,
    companyId: string,
    input: AssetInput,
    category: AssetCategory,
    residual: Money,
    source: Extract<AssetInput['source'], { kind: 'opening' }>,
    actorId: string,
  ) {
    const company = await tx.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { booksBeginOn: true },
    });
    const booksBegin = toIsoDate(company.booksBeginOn);
    if (input.acquiredOn >= booksBegin) {
      refuse('acquiredOn', `These books began on ${say(booksBegin)}. For anything bought since, use the other options.`);
    }
    if (category.tax && !input.putToUseOn) refuse('putToUseOn', 'Enter when you started using it.');

    const cost = Money.of(input.cost);
    const accumulated = category.tax ? Money.of(source.accumulated) : Money.zero();
    if (accumulated.greaterThan(cost.minus(residual))) {
      refuse('source.accumulated', 'This is more than can be written off. Check the cost and the value left at the end.');
    }

    // A purchase earlier in the same tax year is an addition, valued at cost.
    const needsTaxValue =
      category.tax !== null && input.putToUseOn! < financialYearOf(booksBegin).startsOn;
    if (needsTaxValue && source.taxValue === null) {
      refuse(
        'source.taxValue',
        'Enter its value in your last income-tax return. Without it the tax figure would be too low.',
      );
    }
    const taxValue = needsTaxValue ? Money.of(source.taxValue!) : null;
    if (taxValue?.greaterThan(cost)) refuse('source.taxValue', 'This cannot be more than the cost.');

    const year = await requireBooksYear(tx, companyId, booksBegin, 'acquiredOn');
    const account = await accountIds(tx, companyId);
    const postings: DraftPosting[] = [
      { accountId: account(category.accountCode), debit: cost.toString() },
      { accountId: account(SYSTEM_ACCOUNT_CODES.capital), credit: cost.minus(accumulated).toString() },
    ];
    if (!accumulated.isZero()) {
      postings.push({ accountId: account(writtenOffAccount(category)), credit: accumulated.toString() });
    }
    const voucher = await this.ledger.post(tx, {
      actorId,
      draft: {
        kind: 'opening_balance',
        companyId,
        financialYearId: year.id,
        voucherDate: booksBegin,
        narration: `Brought in ${input.name}`,
        lines: [],
        postings,
      },
    });
    return {
      source: 'opening',
      openingOn: new Date(booksBegin),
      openingAccumulated: accumulated.toString(),
      openingTaxWdv: taxValue?.toString() ?? null,
      sourceVoucherId: voucher.id,
      sourceVoucherDate: new Date(voucher.voucherDate),
    };
  }

  /** Bill lines booked to a fixed-asset account and not yet in the register. */
  async billLines(tx: TenantClient, companyId: string): Promise<BillLine[]> {
    const accounts = await tx.ledgerAccount.findMany({
      where: { companyId, accountKind: 'fixed_asset' },
      select: { id: true, code: true, name: true },
    });
    const byId = new Map(accounts.map((account) => [account.id, account]));

    const lines = await tx.voucherLine.findMany({
      where: {
        companyId,
        ledgerAccountId: { in: [...byId.keys()] },
        voucher: { kind: 'purchase_bill', status: 'posted' },
      },
      select: {
        id: true,
        description: true,
        quantity: true,
        taxableValue: true,
        itcEligible: true,
        ledgerAccountId: true,
        taxes: { select: { amount: true } },
        assets: { where: { removedAt: null }, select: { cost: true } },
        voucher: {
          select: { id: true, number: true, reference: true, voucherDate: true, party: { select: { name: true } } },
        },
      },
      orderBy: [{ voucherDate: 'desc' }, { lineNo: 'asc' }],
    });

    return lines.flatMap((line) => {
      const account = byId.get(line.ledgerAccountId!)!;
      const tax = Money.sum(line.taxes.map((t) => Money.of(t.amount.toString())));
      // GST you cannot claim back is part of what the thing cost you.
      const cost = Money.of(line.taxableValue.toString()).plus(line.itcEligible ? Money.zero() : tax);
      const remaining = cost.minus(Money.sum(line.assets.map((a) => Money.of(a.cost.toString()))));
      if (!remaining.isPositive()) return [];
      return [
        {
          id: line.id,
          description: line.description,
          quantity: line.quantity.toString(),
          accountCode: account.code,
          account: account.name,
          cost: cost.toString(),
          remaining: remaining.toString(),
          bill: {
            id: line.voucher.id,
            number: line.voucher.number,
            reference: line.voucher.reference,
            date: toIsoDate(line.voucher.voucherDate),
            supplier: line.voucher.party?.name ?? null,
          },
        },
      ];
    });
  }

  async putToUse(tx: TenantClient, companyId: string, id: string, on: IsoDate) {
    const asset = await loadAsset(tx, companyId, id);
    if (asset.putToUseOn) throw new ConflictError(`${asset.name} is already in use.`);
    if (asset.disposal) throw new ConflictError(`${asset.name} is no longer yours.`);
    if (on > todayInIst()) refuse('on', 'That day has not come yet.');
    if (on < asset.acquiredOn) refuse('on', 'It cannot be in use before you had it.');
    await tx.asset.update({ where: { id }, data: { putToUseOn: new Date(on) } });
    return { id };
  }

  /**
   * Sold, or thrown away.
   *
   * One entry does everything: the wear up to that day, the money, and the
   * difference as a profit or a loss. The cost and everything written off it
   * leave the books together.
   */
  async dispose(tx: TenantClient, companyId: string, id: string, input: DisposalInput, actorId: string) {
    const asset = await loadAsset(tx, companyId, id);
    if (asset.disposal) throw new ConflictError(`${asset.name} has already been sold or scrapped.`);
    if (input.on > todayInIst()) refuse('on', 'That day has not come yet.');
    if (input.on < asset.enteredOn || (asset.putToUseOn && input.on < asset.putToUseOn)) {
      refuse('on', 'That is before you had it in use.');
    }
    const lastCharge = asset.charges.at(-1);
    if (lastCharge && input.on < lastCharge.to) {
      refuse('on', `Depreciation is charged up to ${say(lastCharge.to)}. Undo that run first, or use a later date.`);
    }

    const year = await requireBooksYear(tx, companyId, input.on, 'on');
    await this.depreciation.assertEarlierYearsCharged(tx, companyId, year, [asset], 'on');

    const value = Money.of(input.value);
    const caughtUp = accumulatedAt(asset, input.on).minus(asset.posted);
    const carrying = asset.cost.minus(asset.posted).minus(caughtUp);
    const gain = value.minus(carrying);

    const account = await accountIds(tx, companyId);
    const proceeds = await this.proceedsAccount(tx, companyId, input, value, account);

    const postings: DraftPosting[] = [];
    const add = (accountId: string, side: 'debit' | 'credit', amount: Money) => {
      if (!amount.isZero()) postings.push({ accountId, [side]: amount.toString() });
    };
    if (proceeds) add(proceeds.accountId, 'debit', value);
    add(account(writtenOffAccount(asset.category)), 'debit', asset.posted);
    add(account(SYSTEM_ACCOUNT_CODES.depreciation), 'debit', caughtUp);
    if (gain.isNegative()) add(account(SYSTEM_ACCOUNT_CODES.lossOnAssetSale), 'debit', gain.abs());
    add(account(asset.category.accountCode), 'credit', asset.cost);
    if (gain.isPositive()) add(account(SYSTEM_ACCOUNT_CODES.profitOnAssetSale), 'credit', gain);

    const voucher = await this.ledger.post(tx, {
      actorId,
      draft: {
        kind: 'journal',
        companyId,
        financialYearId: year.id,
        voucherDate: input.on,
        reference: input.reference,
        narration: `${value.isZero() ? 'Scrapped' : 'Sold'} ${asset.name} (${asset.code})`,
        lines: [],
        postings,
      },
    });
    await tx.asset.update({
      where: { id },
      data: {
        disposedOn: new Date(input.on),
        disposalValue: value.toString(),
        disposalDepreciation: caughtUp.toString(),
        disposalReference: input.reference,
        disposalVoucherId: voucher.id,
        disposalVoucherDate: new Date(input.on),
        disposalInvoiceId: proceeds?.invoiceId ?? null,
      },
    });
    return { id, number: voucher.number, gain: gain.toString() };
  }

  /**
   * Where the money went. With a GST invoice the customer already owes it and
   * the invoice credited Sales, so it is taken back out of Sales here: selling
   * the office car is not turnover.
   */
  private async proceedsAccount(
    tx: TenantClient,
    companyId: string,
    input: DisposalInput,
    value: Money,
    account: (code: string) => string,
  ): Promise<{ accountId: string; invoiceId?: string } | null> {
    if (value.isZero()) return null;
    if (!input.proceeds) refuse('proceeds', 'Choose where the money went.');

    if (input.proceeds.kind === 'account') {
      const target = await tx.ledgerAccount.findFirst({
        where: {
          id: input.proceeds.accountId,
          companyId,
          archivedAt: null,
          accountKind: { in: ['cash', 'bank'] },
        },
        select: { id: true },
      });
      if (!target) refuse('proceeds', 'Choose the cash or bank account the money went into.');
      return { accountId: target.id };
    }

    const invoice = await tx.voucher.findFirst({
      where: { id: input.proceeds.voucherId, companyId, kind: 'sales_invoice', status: 'posted' },
      select: { id: true, number: true, voucherDate: true, lines: { select: { taxableValue: true } } },
    });
    if (!invoice) refuse('proceeds', 'Choose the invoice you raised for it.');
    const used = await tx.asset.findMany({
      where: { companyId, disposalInvoiceId: invoice.id },
      select: { disposalValue: true },
    });
    // What the invoice credited to Sales, less what other assets took from it.
    const left = Money.sum(invoice.lines.map((l) => Money.of(l.taxableValue.toString()))).minus(
      Money.sum(used.map((u) => Money.of(u.disposalValue!.toString()))),
    );
    if (value.greaterThan(left)) {
      refuse('value', `Invoice ${invoice.number} has only ₹${left.toDecimal().toFixed(2)} before GST for this.`);
    }
    if (toIsoDate(invoice.voucherDate) > input.on) {
      refuse('on', `Invoice ${invoice.number} is dated ${say(toIsoDate(invoice.voucherDate))}. Use that date or later.`);
    }
    return { accountId: account(SYSTEM_ACCOUNT_CODES.sales), invoiceId: invoice.id };
  }

  async undoDisposal(tx: TenantClient, companyId: string, id: string, actorId: string) {
    const asset = await loadAsset(tx, companyId, id);
    if (!asset.disposal) throw new ConflictError(`${asset.name} has not been sold.`);
    const reversal = await this.ledger.reverse(tx, {
      voucherId: asset.row.disposalVoucherId!,
      actorId,
      narration: `Sale of ${asset.name} (${asset.code}), undone`,
    });
    await tx.asset.update({
      where: { id },
      data: {
        disposedOn: null,
        disposalValue: null,
        disposalDepreciation: null,
        disposalReference: null,
        disposalVoucherId: null,
        disposalVoucherDate: null,
        disposalInvoiceId: null,
      },
    });
    return { id, number: reversal.number };
  }

  /** For an entry made by mistake. Something you no longer have is sold or scrapped. */
  async remove(tx: TenantClient, companyId: string, id: string, actorId: string) {
    const asset = await loadAsset(tx, companyId, id);
    if (asset.disposal) throw new ConflictError(`Undo the sale of ${asset.name} first.`);
    if (asset.charges.length > 0) {
      throw new ConflictError(
        `Depreciation has been charged on ${asset.name}. Undo that run first, or sell or scrap it instead.`,
      );
    }
    // A bill's entry belongs to the bill. The others were written for this.
    if (asset.row.source !== 'bill') {
      await this.ledger.reverse(tx, {
        voucherId: asset.row.sourceVoucherId!,
        actorId,
        narration: `${asset.name} (${asset.code}) entered by mistake`,
      });
    }
    await tx.asset.update({ where: { id }, data: { removedAt: new Date(), removedBy: actorId } });
    return { id };
  }

  /** F13 AC4: applied only because somebody said so, and recorded as theirs. */
  async setAdditional(tx: TenantClient, companyId: string, id: string, accept: boolean, actorId: string) {
    const asset = await loadAsset(tx, companyId, id);
    if (accept && (!asset.category.additionalEligible || asset.opening)) {
      throw new ConflictError('The extra 20% is only for new machinery bought for manufacturing or power.');
    }
    await tx.asset.update({
      where: { id },
      data: {
        additionalAcceptedAt: accept ? new Date() : null,
        additionalAcceptedBy: accept ? actorId : null,
      },
    });
    return { id, accepted: accept };
  }
}

const writtenOffAccount = (category: AssetCategory): string =>
  category.intangible
    ? SYSTEM_ACCOUNT_CODES.accumulatedAmortisation
    : SYSTEM_ACCOUNT_CODES.accumulatedDepreciation;
