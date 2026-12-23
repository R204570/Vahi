import { Injectable, Logger } from '@nestjs/common';
import { Money, toIsoDate } from '@vahi/contracts';
import { Prisma } from '../../../../generated/prisma/index.js';
import {
  ConflictError,
  NotFoundError,
  PeriodLockedError,
  UnbalancedVoucherError,
  ValidationError,
} from '../../../kernel/errors/domain-error.js';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import { EVENTS, OutboxService } from '../../../kernel/outbox/outbox.service.js';
import {
  VoucherTypeRegistry,
  type ComputedTax,
  type PostingAccounts,
  type PostingContext,
  type PostingInstruction,
  type VoucherDraft,
} from '../../../kernel/registry/voucher-type.registry.js';
import { computeDocument, type SupplyContext } from '../../tax-engine/contracts/index.js';
import type {
  AccountBalance,
  LedgerPort,
  PostVoucherInput,
  PostedVoucher,
  ReverseVoucherInput,
} from '../contracts/ledger.port.js';
import { ChartOfAccountsResolver } from '../infrastructure/chart-of-accounts.resolver.js';
import { NumberAllocator } from '../infrastructure/number-allocator.js';

/**
 * The posting engine.
 *
 * Read what it does *not* contain: no mention of invoices, purchases, receipts
 * or any specific document. It asks the registered voucher type to validate
 * itself and to describe its own postings, then does the same six things for
 * every kind — resolve accounts, compute tax, allocate a number, build the
 * journal, prove it balances, write it.
 *
 * That is TR-3.2.2 made real: a new document type is a new `VoucherTypeDefinition`
 * and one registration line. Nothing in this file changes.
 */
@Injectable()
export class PostingEngine implements LedgerPort {
  private readonly logger = new Logger(PostingEngine.name);

  constructor(
    private readonly voucherTypes: VoucherTypeRegistry,
    private readonly accounts: ChartOfAccountsResolver,
    private readonly numbers: NumberAllocator,
    private readonly outbox: OutboxService,
  ) {}

  async post(tx: TenantClient, input: PostVoucherInput): Promise<PostedVoucher> {
    const { draft, actorId } = input;
    const type = this.voucherTypes.require(draft.kind);

    // 1 — the type validates its own rules. The engine holds none of them.
    const issues = type.validate(draft);
    if (issues.length > 0) {
      const errors: Record<string, string[]> = {};
      for (const issue of issues) (errors[issue.path] ??= []).push(issue.message);
      // The summary repeats the field messages rather than saying "validation
      // failed": these are written for the person who hit them, and a log line
      // that names the actual problem saves a round trip.
      throw new ValidationError(issues.map((i) => i.message).join(' '), errors);
    }
    await this.assertOpen(tx, draft.companyId, draft.voucherDate);

    // 2 — resolve the company's chart of accounts once.
    const accounts = await this.accounts.resolve(tx, draft.companyId, draft.partyId ?? null);

    // 3 — tax. Pure, and identical for every kind that declares a tax profile.
    const context = await this.buildContext(tx, draft, accounts, type.taxProfile);

    // 4 — the number. Allocated inside this transaction, so a rollback takes it
    // back and leaves no gap (TR-4.1.5).
    const { number, seriesId } = await this.numbers.allocate(tx, {
      companyId: draft.companyId,
      branchId: draft.branchId ?? null,
      kind: draft.kind,
      financialYearId: draft.financialYearId,
      defaults: type.numbering,
    });

    // 5 — the type describes its postings; the engine never guesses them.
    const postings = type.toPostings(context);
    this.assertBalanced(postings);

    // 6 — write. One transaction covering voucher, lines, taxes, journal and outbox.
    const voucher = await tx.voucher.create({
      data: {
        companyId: draft.companyId,
        branchId: draft.branchId ?? null,
        financialYearId: draft.financialYearId,
        kind: draft.kind as never,
        status: 'posted',
        seriesId,
        number,
        voucherDate: new Date(draft.voucherDate),
        dueDate: draft.dueDate ? new Date(draft.dueDate) : null,
        partyId: draft.partyId ?? null,
        gstRegistrationId: draft.gstRegistrationId ?? null,
        placeOfSupply: draft.placeOfSupply ?? null,
        isReverseCharge: draft.isReverseCharge ?? false,
        isExport: draft.isExport ?? false,
        exportType: draft.exportType ?? null,
        currency: draft.currency ?? 'INR',
        exchangeRate: draft.exchangeRate ?? '1',
        subtotal: context.subtotal.toString(),
        discountTotal: context.discountTotal.toString(),
        taxTotal: context.taxTotal.toString(),
        cessTotal: context.cessTotal.toString(),
        roundOff: context.roundOff.toString(),
        grandTotal: context.grandTotal.toString(),
        reference: draft.reference ?? null,
        narration: draft.narration ?? null,
        internalNote: draft.internalNote ?? null,
        supersedesId: draft.supersedesId ?? null,
        reversalOfId: draft.reversalOfId ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        postedAt: new Date(),
        postedBy: actorId,
        createdBy: actorId,
        updatedBy: actorId,
      },
      select: { id: true, voucherDate: true },
    });

    await this.writeLines(tx, voucher.id, draft, context);
    await this.writeJournal(tx, voucher.id, draft, postings);
    await this.numbers.linkAllocation(tx, seriesId, number, voucher.id);

    // 7 — the event, in the same transaction. No dual write, ever.
    await this.outbox.emit(tx, {
      type: EVENTS.VoucherPosted,
      version: 1,
      aggregateType: 'voucher',
      aggregateId: voucher.id,
      companyId: draft.companyId,
      payload: {
        voucherId: voucher.id,
        kind: draft.kind,
        number,
        voucherDate: draft.voucherDate,
        partyId: draft.partyId ?? null,
        grandTotal: context.grandTotal.toString(),
        gstBearing: type.gstBearing,
        movesStock: type.movesStock,
      },
      metadata: { actorId },
    });

    this.logger.log(`Posted ${type.label} ${number} for ${context.grandTotal.toString()}`);

    return {
      id: voucher.id,
      number,
      kind: draft.kind,
      status: 'posted',
      voucherDate: draft.voucherDate,
      grandTotal: context.grandTotal.toString(),
      taxTotal: context.taxTotal.toString(),
      subtotal: context.subtotal.toString(),
      partyId: draft.partyId ?? null,
    };
  }

  async reverse(tx: TenantClient, input: ReverseVoucherInput): Promise<PostedVoucher> {
    const original = await tx.voucher.findFirst({
      where: { id: input.voucherId, status: 'posted' },
      select: {
        id: true,
        companyId: true,
        branchId: true,
        financialYearId: true,
        kind: true,
        number: true,
        voucherDate: true,
        journalLines: { orderBy: { lineNo: 'asc' } },
      },
    });
    if (!original) throw new NotFoundError('That entry');
    await this.assertOpen(tx, original.companyId, toIsoDate(original.voucherDate));

    if (this.voucherTypes.require(original.kind).taxProfile !== 'none') {
      throw new ConflictError(
        `${original.number} carries tax. Undo it with a credit or debit note, so the return shows it.`,
      );
    }
    const already = await tx.voucher.findFirst({
      where: { reversalOfId: original.id },
      select: { number: true },
    });
    if (already) {
      throw new ConflictError(`${original.number} has already been undone by ${already.number}.`);
    }

    return this.post(tx, {
      actorId: input.actorId,
      draft: {
        kind: original.kind,
        companyId: original.companyId,
        branchId: original.branchId,
        financialYearId: original.financialYearId,
        // The same day, so any period that included the entry includes its undoing.
        voucherDate: original.voucherDate.toISOString().slice(0, 10),
        reference: original.number,
        narration: input.narration,
        reversalOfId: original.id,
        lines: [],
        postings: original.journalLines.map((line) => ({
          accountId: line.accountId,
          partyId: line.partyId,
          costCentreId: line.costCentreId,
          ...(line.debit.isZero()
            ? { debit: line.credit.toString() }
            : { credit: line.debit.toString() }),
        })),
      },
    });
  }

  async saveDraft(tx: TenantClient, input: PostVoucherInput): Promise<{ id: string }> {
    const { draft, actorId } = input;
    const type = this.voucherTypes.require(draft.kind);
    const accounts = await this.accounts.resolve(tx, draft.companyId, draft.partyId ?? null);
    const context = await this.buildContext(tx, draft, accounts, type.taxProfile);

    // A draft carries no number and no journal — it is not yet a document.
    const voucher = await tx.voucher.create({
      data: {
        companyId: draft.companyId,
        branchId: draft.branchId ?? null,
        financialYearId: draft.financialYearId,
        kind: draft.kind as never,
        status: 'draft',
        voucherDate: new Date(draft.voucherDate),
        dueDate: draft.dueDate ? new Date(draft.dueDate) : null,
        partyId: draft.partyId ?? null,
        gstRegistrationId: draft.gstRegistrationId ?? null,
        placeOfSupply: draft.placeOfSupply ?? null,
        isReverseCharge: draft.isReverseCharge ?? false,
        isExport: draft.isExport ?? false,
        currency: draft.currency ?? 'INR',
        subtotal: context.subtotal.toString(),
        discountTotal: context.discountTotal.toString(),
        taxTotal: context.taxTotal.toString(),
        cessTotal: context.cessTotal.toString(),
        roundOff: context.roundOff.toString(),
        grandTotal: context.grandTotal.toString(),
        reference: draft.reference ?? null,
        narration: draft.narration ?? null,
        createdBy: actorId,
        updatedBy: actorId,
      },
      select: { id: true },
    });

    await this.writeLines(tx, voucher.id, draft, context);
    return { id: voucher.id };
  }

  async balanceOf(
    tx: TenantClient,
    companyId: string,
    accountId: string,
    asOf?: string,
  ): Promise<AccountBalance> {
    const account = await tx.ledgerAccount.findFirstOrThrow({
      where: { id: accountId, companyId },
      select: { id: true, code: true, name: true, openingBalance: true, openingDrCr: true, group: { select: { nature: true } } },
    });

    // Parameterised throughout, including the optional cut-off (SEC-5.2).
    const cutoff = asOf ? Prisma.sql`AND voucher_date <= ${new Date(asOf)}` : Prisma.empty;
    const [totals] = await tx.$queryRaw<Array<{ debit: string; credit: string }>>`
      SELECT COALESCE(SUM(debit), 0)::TEXT AS debit,
             COALESCE(SUM(credit), 0)::TEXT AS credit
        FROM ledger.journal_lines
       WHERE company_id = ${companyId}::uuid
         AND account_id = ${accountId}::uuid
         ${cutoff}`;

    const opening = Money.of(account.openingBalance.toString());
    const openingDebit = account.openingDrCr === 'DR' ? opening : Money.zero();
    const openingCredit = account.openingDrCr === 'CR' ? opening : Money.zero();

    const debit = Money.of(totals?.debit ?? '0').plus(openingDebit);
    const credit = Money.of(totals?.credit ?? '0').plus(openingCredit);

    const nature = account.group.nature;
    const debitPositive = nature === 'asset' || nature === 'expense';
    const balance = debitPositive ? debit.minus(credit) : credit.minus(debit);

    return {
      accountId: account.id,
      code: account.code,
      name: account.name,
      debit: debit.toString(),
      credit: credit.toString(),
      balance: balance.toString(),
      drCr: debitPositive ? 'DR' : 'CR',
    };
  }

  /**
   * The database refuses this too, and is the guarantee. Asking first turns a
   * constraint failure into a sentence somebody can act on.
   */
  private async assertOpen(tx: TenantClient, companyId: string, date: string): Promise<void> {
    if (await this.isPeriodLocked(tx, companyId, date)) {
      throw new PeriodLockedError(date, 'its GST return is filed');
    }
  }

  async isPeriodLocked(tx: TenantClient, companyId: string, date: string): Promise<boolean> {
    const lock = await tx.periodLock.findFirst({
      where: {
        companyId,
        unlockedAt: null,
        lockedFrom: { lte: new Date(date) },
        lockedTo: { gte: new Date(date) },
      },
      select: { id: true },
    });
    return lock !== null;
  }

  // -------------------------------------------------------------------------

  private async buildContext(
    tx: TenantClient,
    draft: VoucherDraft,
    accounts: PostingAccounts,
    taxProfile: 'outward' | 'inward' | 'none',
  ): Promise<PostingContext> {
    if (taxProfile === 'none' || draft.lines.length === 0) {
      /**
       * A document with no lines and no tax is worth one side of its own
       * journal — debits and credits are equal, so either side is its value.
       *
       * This used to sum the draft's postings and halve them, which was right
       * only for a journal or a contra, where the caller supplies both sides.
       * A receipt supplies just the bank leg and lets the voucher type generate
       * the other, so halving reported it as worth half the money that arrived
       * — and every allocation against it was then refused as over-applied.
       *
       * Summing one side is correct for both shapes — but it must be whichever
       * side the caller actually supplied. A receipt supplies its bank leg as a
       * debit (money in); a payment supplies the same leg as a credit (money
       * out). Summing debits alone valued every supplier payment at nil, so no
       * allocation against a bill could ever succeed.
       */
      const sideTotal = (side: 'debit' | 'credit') =>
        Money.sum(
          (draft.postings ?? [])
            .filter((posting) => posting[side] && !Money.of(posting[side]!).isZero())
            .map((posting) => Money.of(posting[side]!)),
        );

      // Equal when the caller supplies a whole balanced journal, so either
      // answers; one is nil when the draft is the single leg of a settlement.
      const debits = sideTotal('debit');
      const total = debits.isZero() ? sideTotal('credit') : debits;
      return {
        draft,
        accounts,
        taxes: [],
        subtotal: total,
        discountTotal: Money.zero(),
        taxTotal: Money.zero(),
        cessTotal: Money.zero(),
        roundOff: Money.zero(),
        grandTotal: total,
      };
    }

    const company = await tx.company.findUniqueOrThrow({
      where: { id: draft.companyId },
      select: { roundingPolicy: true },
    });

    const supplierState = await this.resolveSupplierState(tx, draft);

    const supply: SupplyContext = {
      supplierStateCode: supplierState,
      placeOfSupply: draft.placeOfSupply ?? supplierState,
      isExport: draft.isExport ?? false,
      exportType: draft.exportType ?? null,
      isReverseCharge: draft.isReverseCharge ?? false,
      roundingPolicy: company.roundingPolicy as 'nearest_1' | 'nearest_5p' | 'none',
    };

    const computed = computeDocument(
      draft.lines.map((line) => ({
        lineNo: line.lineNo,
        quantity: line.quantity,
        rate: line.rate,
        discountPct: line.discountPct,
        discountAmount: line.discountAmount,
        gstRate: line.gstRate ?? '0',
      })),
      supply,
    );

    const taxAccounts = taxProfile === 'outward' ? accounts.taxOutput : accounts.taxInput;

    const draftLines = new Map(draft.lines.map((line) => [line.lineNo, line]));

    const taxes: ComputedTax[] = computed.lines.map((line) => {
      const source = draftLines.get(line.lineNo);
      // Credit the law withholds is not an asset; it is part of the cost, and
      // lands wherever the rest of the line did.
      const costAccount =
        taxProfile === 'inward' && source?.itcEligible === false
          ? (source.ledgerAccountId ?? accounts.purchases)
          : null;
      return {
        lineNo: line.lineNo,
        taxableValue: line.taxableValue,
        components: line.components.map((c) => ({
          component: c.component,
          rate: c.rate,
          amount: c.amount,
          accountId: costAccount ?? taxAccounts[c.component],
        })),
      };
    });

    /**
     * What an inward reverse-charge bill is worth is what the supplier is owed:
     * the taxable value, unrounded, because they charge no tax. Including our
     * own tax here made the bill look larger than the payable the journal books,
     * and paying it off meant overpaying the supplier by the GST.
     */
    const payableOnly = taxProfile === 'inward' && supply.isReverseCharge;

    return {
      draft,
      accounts,
      taxes,
      subtotal: computed.subtotal,
      discountTotal: computed.discountTotal,
      taxTotal: computed.taxTotal,
      cessTotal: computed.cessTotal,
      roundOff: payableOnly ? Money.zero() : computed.roundOff,
      grandTotal: payableOnly
        ? Money.sum(taxes.map((t) => t.taxableValue))
        : computed.grandTotal,
    };
  }

  private async resolveSupplierState(tx: TenantClient, draft: VoucherDraft): Promise<string> {
    if (draft.gstRegistrationId) {
      const reg = await tx.gstRegistration.findUnique({
        where: { id: draft.gstRegistrationId },
        select: { stateCode: true },
      });
      if (reg) return reg.stateCode;
    }
    const primary = await tx.gstRegistration.findFirst({
      where: { companyId: draft.companyId, isPrimary: true },
      select: { stateCode: true },
    });
    // An unregistered company still trades; it simply charges no GST.
    return primary?.stateCode ?? draft.placeOfSupply ?? '27';
  }

  private async writeLines(
    tx: TenantClient,
    voucherId: string,
    draft: VoucherDraft,
    context: PostingContext,
  ): Promise<void> {
    if (draft.lines.length === 0) return;

    for (const line of draft.lines) {
      const tax = context.taxes.find((t) => t.lineNo === line.lineNo);
      const created = await tx.voucherLine.create({
        data: {
          companyId: draft.companyId,
          voucherId,
          voucherDate: new Date(draft.voucherDate),
          lineNo: line.lineNo,
          itemId: line.itemId ?? null,
          description: line.description,
          hsnCode: line.hsnCode ?? null,
          uqc: line.uqc ?? null,
          quantity: line.quantity,
          rate: line.rate,
          discountPct: line.discountPct ?? '0',
          discountAmount: line.discountAmount ?? '0',
          taxableValue: tax?.taxableValue.toString() ?? '0',
          gstRate: line.gstRate ?? '0',
          godownId: line.godownId ?? null,
          costCentreId: line.costCentreId ?? null,
          ledgerAccountId: line.ledgerAccountId ?? null,
          itcEligible: line.itcEligible ?? true,
        },
        select: { id: true },
      });

      if (tax && tax.components.length > 0) {
        await tx.lineTax.createMany({
          data: tax.components.map((c) => ({
            companyId: draft.companyId,
            voucherLineId: created.id,
            component: c.component as never,
            rate: c.rate,
            amount: c.amount.toString(),
            accountId: c.accountId,
          })),
        });
      }
    }
  }

  private async writeJournal(
    tx: TenantClient,
    voucherId: string,
    draft: VoucherDraft,
    postings: readonly PostingInstruction[],
  ): Promise<void> {
    await tx.journalLine.createMany({
      data: postings.map((posting, index) => ({
        companyId: draft.companyId,
        voucherId,
        voucherDate: new Date(draft.voucherDate),
        lineNo: index + 1,
        accountId: posting.accountId,
        partyId: posting.partyId ?? null,
        costCentreId: posting.costCentreId ?? null,
        debit: posting.side === 'debit' ? posting.amount.toString() : '0',
        credit: posting.side === 'credit' ? posting.amount.toString() : '0',
        currency: draft.currency ?? 'INR',
        narration: posting.narration ?? draft.narration ?? null,
      })),
    });
  }

  /**
   * The database enforces this too, with a deferred constraint trigger. We check
   * here as well so the caller gets a message naming the difference instead of a
   * constraint violation at COMMIT — belt and braces, and the braces are the
   * ones that hold.
   */
  private assertBalanced(postings: readonly PostingInstruction[]): void {
    if (postings.length === 0) {
      throw new ValidationError('A posted voucher must produce at least one journal line.');
    }
    const debit = Money.sum(postings.filter((p) => p.side === 'debit').map((p) => p.amount));
    const credit = Money.sum(postings.filter((p) => p.side === 'credit').map((p) => p.amount));
    const difference = debit.minus(credit);
    if (!difference.isZero()) {
      throw new UnbalancedVoucherError(difference.toString());
    }
  }
}
