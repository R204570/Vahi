import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Money } from '@vahi/contracts';
import { PrismaClient } from '../generated/prisma/index.js';
import { OutboxService } from '../src/kernel/outbox/outbox.service.js';
import { VoucherTypeRegistry } from '../src/kernel/registry/voucher-type.registry.js';
import type { VoucherDraft } from '../src/kernel/registry/voucher-type.registry.js';
import { PostingEngine } from '../src/modules/ledger/application/posting-engine.service.js';
import { ChartOfAccountsResolver } from '../src/modules/ledger/infrastructure/chart-of-accounts.resolver.js';
import { NumberAllocator } from '../src/modules/ledger/infrastructure/number-allocator.js';
import { salesInvoiceType } from '../src/modules/billing/domain/sales-invoice.type.js';
import { purchaseBillType } from '../src/modules/purchases/domain/purchase-bill.type.js';
import { paymentType, receiptType } from '../src/modules/payments/domain/receipt.type.js';
import { AllocationService } from '../src/modules/payments/application/allocation.service.js';
import { CompanyProvisioner } from '../src/app/provisioning/company-provisioner.service.js';
import { trialBalanceReport } from '../src/modules/reporting/domain/trial-balance.report.js';

/**
 * Money moving, and what it settles.
 *
 * The claim under test is the one the whole design rests on: **an allocation is
 * not a posting.** A receipt's journal is complete when it posts; which invoices
 * it clears is recorded separately and can be changed without a single ledger
 * correction. The last test here is what proves it.
 */

function required(testName: string, fallbackName: string): string {
  const value = process.env[testName] ?? process.env[fallbackName];
  if (!value) {
    throw new Error(
      `Neither ${testName} nor ${fallbackName} is set. Run through npm test -w @vahi/api, ` +
        `and create the test database with npm run db:test:setup.`,
    );
  }
  return value;
}

const prisma = new PrismaClient({
  datasourceUrl: required('TEST_APP_DATABASE_URL', 'APP_DATABASE_URL'),
});
const owner = new PrismaClient({ datasourceUrl: required('TEST_DATABASE_URL', 'DATABASE_URL') });

const registry = new VoucherTypeRegistry();
const outbox = new OutboxService();
const engine = new PostingEngine(
  registry,
  new ChartOfAccountsResolver(),
  new NumberAllocator(),
  outbox,
);
const allocations = new AllocationService();

let orgId = '';
let companyId = '';
let financialYearId = '';
let customerId = '';
let supplierId = '';
let cashId = '';
const actorId = '00000000-0000-4000-8000-000000000002';

async function scoped<T>(work: (tx: never) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${orgId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.user_id', ${actorId}, true)`;
    return work(tx as never);
  });
}

beforeAll(async () => {
  registry.register(salesInvoiceType);
  registry.register(receiptType);
  registry.register(paymentType);
  registry.register(purchaseBillType);

  const org = await owner.organization.create({
    data: { legalName: `Alloc Org ${Date.now()}`, encryptionKeyId: 'local/test' },
    select: { id: true },
  });
  orgId = org.id;

  const provisioned = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${orgId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.company_id', '', true)`;
    return new CompanyProvisioner(outbox).provision(tx as never, {
      organizationId: orgId,
      legalName: 'Allocation Test Co',
      entityType: 'private_limited',
      booksBeginOn: '2025-04-01',
      actorId,
    });
  });

  companyId = provisioned.companyId;
  financialYearId = provisioned.financialYearId;

  await scoped(async (tx) => {
    const t = tx as unknown as PrismaClient;
    await t.gstRegistration.create({
      data: {
        companyId,
        gstin: '27AAPFU0939F1ZV',
        stateCode: '27',
        legalName: 'Allocation Test Co',
        isPrimary: true,
        address: {},
      },
    });

    const group = await t.accountGroup.findFirstOrThrow({
      where: { companyId, name: 'Trade Receivables' },
      select: { id: true },
    });
    const account = await t.ledgerAccount.create({
      data: { companyId, groupId: group.id, code: 'D-0001', name: 'Sunrise Garments', accountKind: 'party' },
      select: { id: true },
    });
    const party = await t.party.create({
      data: {
        companyId,
        code: 'C-0001',
        name: 'Sunrise Garments',
        role: 'customer',
        stateCode: '27',
        ledgerAccountId: account.id,
      },
      select: { id: true },
    });
    customerId = party.id;

    const payables = await t.accountGroup.findFirstOrThrow({
      where: { companyId, name: 'Trade Payables' },
      select: { id: true },
    });
    const supplierAccount = await t.ledgerAccount.create({
      data: { companyId, groupId: payables.id, code: 'C-0002', name: 'Meridian Yarns', accountKind: 'party' },
      select: { id: true },
    });
    const supplier = await t.party.create({
      data: {
        companyId,
        code: 'S-0001',
        name: 'Meridian Yarns',
        role: 'supplier',
        stateCode: '27',
        ledgerAccountId: supplierAccount.id,
      },
      select: { id: true },
    });
    supplierId = supplier.id;

    const cash = await t.ledgerAccount.findFirstOrThrow({
      where: { companyId, code: '1000' },
      select: { id: true },
    });
    cashId = cash.id;
  });
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.$disconnect();
});

const invoice = (): VoucherDraft => ({
  kind: 'sales_invoice',
  companyId,
  financialYearId,
  voucherDate: '2025-06-15',
  partyId: customerId,
  placeOfSupply: '27',
  lines: [{ lineNo: 1, description: 'Cloth', quantity: '10', rate: '1000', gstRate: '5' }],
});

const receipt = (amount: string): VoucherDraft => ({
  kind: 'receipt',
  companyId,
  financialYearId,
  voucherDate: '2025-07-01',
  partyId: customerId,
  lines: [],
  postings: [{ accountId: cashId, debit: amount }],
});

describe('a receipt', () => {
  it('debits the bank and credits the customer, with no tax leg', async () => {
    const posted = await scoped((tx) => engine.post(tx, { draft: receipt('5000'), actorId }));

    const lines = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: posted.id },
        select: { debit: true, credit: true, account: { select: { code: true } } },
      }),
    );

    expect(lines).toHaveLength(2);
    const bank = lines.find((l) => l.account.code === '1000');
    const party = lines.find((l) => l.account.code === 'D-0001');
    expect(Money.of(bank!.debit.toString()).toString()).toBe(Money.of('5000').toString());
    expect(Money.of(party!.credit.toString()).toString()).toBe(Money.of('5000').toString());

    // GST is charged on supply, not on payment. A tax leg here would
    // double-count against the invoice that already carried it.
    expect(lines.map((l) => l.account.code)).not.toContain('2210');
  });
});

/**
 * A payment supplies its bank leg as a *credit* — money leaving — where a
 * receipt supplies a debit. That asymmetry is the whole of the bug below.
 */
const payment = (amount: string): VoucherDraft => ({
  kind: 'payment',
  companyId,
  financialYearId,
  voucherDate: '2025-07-02',
  partyId: supplierId,
  lines: [],
  postings: [{ accountId: cashId, credit: amount }],
});

describe('a payment', () => {
  /**
   * Regression. The no-tax valuation path summed the draft's *debits* to find
   * what a settlement was worth. A receipt supplies its bank leg as a debit, so
   * receipts were valued correctly and this went unnoticed; a payment supplies
   * a credit, so every supplier payment posted with a grand total of nil — and
   * any allocation against a bill was then refused as applying more than the
   * payment was worth. Supplier payments were, in effect, entirely unusable.
   */
  it('is worth the money that left, not nil', async () => {
    const posted = await scoped((tx) => engine.post(tx, { draft: payment('7500'), actorId }));
    expect(Money.of(posted.grandTotal).toString()).toBe(Money.of('7500').toString());
  });

  it('credits the bank and debits the supplier — the mirror of a receipt', async () => {
    const posted = await scoped((tx) => engine.post(tx, { draft: payment('4200'), actorId }));

    const lines = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: posted.id },
        select: { debit: true, credit: true, account: { select: { code: true } } },
      }),
    );

    expect(lines).toHaveLength(2);
    const bank = lines.find((l) => l.account.code === '1000');
    const party = lines.find((l) => l.account.code === 'C-0002');
    expect(Money.of(bank!.credit.toString()).toString()).toBe(Money.of('4200').toString());
    expect(Money.of(party!.debit.toString()).toString()).toBe(Money.of('4200').toString());
  });
});

/**
 * One party, both sides: they buy from us and we buy from them. Nothing but the
 * kind of document says which way the money should go.
 */
describe('which money may clear which document', () => {
  const bill = (partyId: string): VoucherDraft => ({
    ...invoice(),
    kind: 'purchase_bill',
    partyId,
    reference: `SUP-${Math.random()}`,
  });

  const apply = (settlementId: string, voucherId: string) =>
    scoped((tx) =>
      allocations.allocate(tx as never, {
        companyId,
        settlementId,
        settlementDate: '2025-07-02',
        actorId,
        lines: [{ voucherId, amount: '100' }],
      }),
    );

  const post = (draft: VoucherDraft) => scoped((tx) => engine.post(tx, { draft, actorId }));

  it('lists only the side that money can clear', async () => {
    const theyOwe = await post(invoice());
    const weOwe = await post(bill(customerId));

    const seenBy = async (kind?: 'receipt' | 'payment') => {
      const docs = await scoped((tx) =>
        allocations.outstandingFor(tx as never, companyId, customerId, '2026-03-31', kind),
      );
      return [docs.some((d) => d.id === theyOwe.id), docs.some((d) => d.id === weOwe.id)];
    };

    expect(await seenBy('receipt')).toEqual([true, false]);
    expect(await seenBy('payment')).toEqual([false, true]);
    expect(await seenBy()).toEqual([true, true]);
  });

  it('lets a payment clear a supplier bill', async () => {
    const owed = await post(bill(supplierId));
    const paid = await post(payment('100'));
    expect(Money.of((await apply(paid.id, owed.id)).unapplied).isZero()).toBe(true);
  });

  /**
   * Regression. The bill's total included the tax we pay the government
   * ourselves, so settling it in full overpaid the supplier. The odd paise
   * matter too: a rounding leg with nothing to round left the journal
   * unbalanced, and such a bill could not be posted at all.
   */
  it('owes a reverse-charge supplier the taxable value and no tax', async () => {
    const owed = await post({
      ...bill(supplierId),
      isReverseCharge: true,
      lines: [{ lineNo: 1, description: 'Freight', quantity: '1', rate: '1000.25', gstRate: '18' }],
    });
    expect(Money.of(owed.grandTotal).toString()).toBe('1000.2500');

    const credited = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findFirstOrThrow({
        where: { voucherId: owed.id, account: { code: 'C-0002' } },
        select: { credit: true },
      }),
    );
    expect(Money.of(credited.credit.toString()).toString()).toBe('1000.2500');
  });

  it('refuses a payment against an invoice, and a receipt against a bill', async () => {
    const theyOwe = await post(invoice());
    const weOwe = await post(bill(customerId));
    const paid = await post({ ...payment('100'), partyId: customerId });
    const received = await post(receipt('100'));

    await expect(apply(paid.id, theyOwe.id)).rejects.toThrow(/not a supplier bill/i);
    await expect(apply(received.id, weOwe.id)).rejects.toThrow(/money you owe/i);
  });

  it("refuses to clear another party's document", async () => {
    const weOweCustomer = await post(bill(customerId));
    const paidSupplier = await post(payment('100'));
    await expect(apply(paidSupplier.id, weOweCustomer.id)).rejects.toThrow(/different party/i);
  });
});

describe('allocation', () => {
  it('clears an invoice it is applied to', async () => {
    const bill = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));

    const before = await scoped((tx) =>
      allocations.outstandingFor(tx as never, companyId, customerId, '2026-03-31'),
    );
    expect(before.some((d) => d.id === bill.id)).toBe(true);

    const money = await scoped((tx) =>
      engine.post(tx, { draft: receipt(bill.grandTotal), actorId }),
    );
    await scoped((tx) =>
      allocations.allocate(tx as never, {
        companyId,
        settlementId: money.id,
        settlementDate: money.voucherDate,
        actorId,
        lines: [{ voucherId: bill.id, amount: bill.grandTotal }],
      }),
    );

    const after = await scoped((tx) =>
      allocations.outstandingFor(tx as never, companyId, customerId, '2026-03-31'),
    );
    expect(after.some((d) => d.id === bill.id)).toBe(false);
  });

  it('leaves a part-paid invoice outstanding for the balance', async () => {
    const bill = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));
    const money = await scoped((tx) => engine.post(tx, { draft: receipt('4000'), actorId }));

    await scoped((tx) =>
      allocations.allocate(tx as never, {
        companyId,
        settlementId: money.id,
        settlementDate: money.voucherDate,
        actorId,
        lines: [{ voucherId: bill.id, amount: '4000' }],
      }),
    );

    const outstanding = await scoped((tx) =>
      allocations.outstandingFor(tx as never, companyId, customerId, '2026-03-31'),
    );
    const row = outstanding.find((d) => d.id === bill.id);
    expect(row).toBeDefined();
    expect(Money.of(row!.outstanding).toString()).toBe(
      Money.of(bill.grandTotal).minus(Money.of('4000')).toString(),
    );
  });

  /**
   * Over-allocation makes an invoice show as over-paid and drives receivables
   * negative — a figure that gets noticed in an audit and cannot be explained.
   */
  it('refuses to apply more than an invoice is worth', async () => {
    const bill = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));
    const tooMuch = Money.of(bill.grandTotal).plus(Money.of('1')).toString();
    const money = await scoped((tx) => engine.post(tx, { draft: receipt(tooMuch), actorId }));

    await expect(
      scoped((tx) =>
        allocations.allocate(tx as never, {
          companyId,
          settlementId: money.id,
          settlementDate: money.voucherDate,
          actorId,
          lines: [{ voucherId: bill.id, amount: tooMuch }],
        }),
      ),
    ).rejects.toThrow(/outstanding/i);
  });

  it('refuses to apply more of a receipt than it is worth', async () => {
    const a = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));
    const b = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));
    const money = await scoped((tx) => engine.post(tx, { draft: receipt('1000'), actorId }));

    await expect(
      scoped((tx) =>
        allocations.allocate(tx as never, {
          companyId,
          settlementId: money.id,
          settlementDate: money.voucherDate,
          actorId,
          lines: [
            { voucherId: a.id, amount: '800' },
            { voucherId: b.id, amount: '800' },
          ],
        }),
      ),
    ).rejects.toThrow(/worth/i);
  });

  it('reports money received but not yet applied', async () => {
    const bill = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));
    const money = await scoped((tx) => engine.post(tx, { draft: receipt('20000'), actorId }));

    const result = await scoped((tx) =>
      allocations.allocate(tx as never, {
        companyId,
        settlementId: money.id,
        settlementDate: money.voucherDate,
        actorId,
        lines: [{ voucherId: bill.id, amount: bill.grandTotal }],
      }),
    );

    // Money on account: received, not attributed to anything yet.
    expect(Money.of(result.unapplied).isPositive()).toBe(true);
    expect(Money.of(result.allocated).plus(Money.of(result.unapplied)).toString()).toBe(
      Money.of('20000').toString(),
    );
  });

  it('keeps the trial balance tying after money moves', async () => {
    const bill = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));
    const money = await scoped((tx) =>
      engine.post(tx, { draft: receipt(bill.grandTotal), actorId }),
    );
    await scoped((tx) =>
      allocations.allocate(tx as never, {
        companyId,
        settlementId: money.id,
        settlementDate: money.voucherDate,
        actorId,
        lines: [{ voucherId: bill.id, amount: bill.grandTotal }],
      }),
    );

    const result = await scoped((tx) =>
      trialBalanceReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );
    expect((result.summary as { difference: string }).difference).toBe('0.0000');
  });

  /**
   * The claim the whole design rests on. Moving a receipt from the wrong
   * invoice to the right one must leave the journal untouched — otherwise every
   * re-application becomes a reversal and a re-post, and a busy month ends with
   * more correction entries than real ones.
   */
  it('re-applying a receipt does not touch the journal', async () => {
    const a = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));
    const b = await scoped((tx) => engine.post(tx, { draft: invoice(), actorId }));
    const money = await scoped((tx) => engine.post(tx, { draft: receipt('5000'), actorId }));

    const before = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: money.id },
        select: { id: true, debit: true, credit: true, accountId: true },
        orderBy: { lineNo: 'asc' },
      }),
    );

    await scoped((tx) =>
      allocations.allocate(tx as never, {
        companyId,
        settlementId: money.id,
        settlementDate: money.voucherDate,
        actorId,
        lines: [{ voucherId: a.id, amount: '5000' }],
      }),
    );
    await scoped((tx) => allocations.unallocate(tx as never, money.id, a.id));
    await scoped((tx) =>
      allocations.allocate(tx as never, {
        companyId,
        settlementId: money.id,
        settlementDate: money.voucherDate,
        actorId,
        lines: [{ voucherId: b.id, amount: '5000' }],
      }),
    );

    const after = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: money.id },
        select: { id: true, debit: true, credit: true, accountId: true },
        orderBy: { lineNo: 'asc' },
      }),
    );

    // Identical rows, identical ids — not merely equivalent totals.
    expect(after).toEqual(before);

    // And the attribution did move.
    const outstanding = await scoped((tx) =>
      allocations.outstandingFor(tx as never, companyId, customerId, '2026-03-31'),
    );
    const rowA = outstanding.find((d) => d.id === a.id);
    const rowB = outstanding.find((d) => d.id === b.id);
    expect(Money.of(rowA!.outstanding).toString()).toBe(Money.of(a.grandTotal).toString());
    expect(Money.of(rowB!.outstanding).lessThan(Money.of(b.grandTotal))).toBe(true);
  });
});
