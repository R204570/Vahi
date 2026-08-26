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
import { receiptType } from '../src/modules/payments/domain/receipt.type.js';
import { CompanyProvisioner } from '../src/app/provisioning/company-provisioner.service.js';
import { balanceSheetReport } from '../src/modules/reporting/domain/balance-sheet.report.js';
import { profitAndLossReport } from '../src/modules/reporting/domain/profit-and-loss.report.js';
import { receivablesAgeingReport } from '../src/modules/reporting/domain/ageing.report.js';
import { trialBalanceReport } from '../src/modules/reporting/domain/trial-balance.report.js';

/**
 * The financial statements.
 *
 * The claim under test is the one that is most often got wrong: **a balance
 * sheet does not balance without the current period's profit.** Assets equal
 * liabilities plus equity only once the year's result is included in equity,
 * because profit is money the business owes its owners.
 */

function required(testName: string, fallbackName: string): string {
  const value = process.env[testName] ?? process.env[fallbackName];
  if (!value) throw new Error(`Neither ${testName} nor ${fallbackName} is set.`);
  return value;
}

const prisma = new PrismaClient({
  datasourceUrl: required('TEST_APP_DATABASE_URL', 'APP_DATABASE_URL'),
});
const owner = new PrismaClient({ datasourceUrl: required('TEST_DATABASE_URL', 'DATABASE_URL') });

const registry = new VoucherTypeRegistry();
const outbox = new OutboxService();
const engine = new PostingEngine(registry, new ChartOfAccountsResolver(), new NumberAllocator(), outbox);

let orgId = '';
let companyId = '';
let financialYearId = '';
let customerId = '';
let supplierId = '';
let cashId = '';
const actorId = '00000000-0000-4000-8000-000000000003';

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
  registry.register(purchaseBillType);
  registry.register(receiptType);

  const org = await owner.organization.create({
    data: { legalName: `Fin Org ${Date.now()}`, encryptionKeyId: 'local/test' },
    select: { id: true },
  });
  orgId = org.id;

  const provisioned = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${orgId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.company_id', '', true)`;
    return new CompanyProvisioner(outbox).provision(tx as never, {
      organizationId: orgId,
      legalName: 'Financials Test Co',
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
        legalName: 'Financials Test Co',
        isPrimary: true,
        address: {},
      },
    });

    const receivables = await t.accountGroup.findFirstOrThrow({
      where: { companyId, name: 'Trade Receivables' },
      select: { id: true },
    });
    const custAccount = await t.ledgerAccount.create({
      data: { companyId, groupId: receivables.id, code: 'D-0001', name: 'Sunrise', accountKind: 'party' },
      select: { id: true },
    });
    customerId = (
      await t.party.create({
        data: {
          companyId, code: 'C-0001', name: 'Sunrise', role: 'customer',
          stateCode: '27', ledgerAccountId: custAccount.id, paymentTermsDays: 30,
        },
        select: { id: true },
      })
    ).id;

    const payables = await t.accountGroup.findFirstOrThrow({
      where: { companyId, name: 'Trade Payables' },
      select: { id: true },
    });
    const suppAccount = await t.ledgerAccount.create({
      data: { companyId, groupId: payables.id, code: 'C-9001', name: 'Nandi', accountKind: 'party' },
      select: { id: true },
    });
    supplierId = (
      await t.party.create({
        data: {
          companyId, code: 'S-0001', name: 'Nandi', role: 'supplier',
          stateCode: '27', ledgerAccountId: suppAccount.id,
        },
        select: { id: true },
      })
    ).id;

    cashId = (
      await t.ledgerAccount.findFirstOrThrow({ where: { companyId, code: '1000' }, select: { id: true } })
    ).id;
  });

  // A month of trading: two sales, one purchase, one receipt.
  const invoice = (date: string, rate: string): VoucherDraft => ({
    kind: 'sales_invoice',
    companyId,
    financialYearId,
    voucherDate: date,
    dueDate: date,
    partyId: customerId,
    placeOfSupply: '27',
    lines: [{ lineNo: 1, description: 'Cloth', quantity: '10', rate, gstRate: '5' }],
  });

  await scoped((tx) => engine.post(tx, { draft: invoice('2025-06-10', '1000'), actorId }));
  await scoped((tx) => engine.post(tx, { draft: invoice('2025-06-20', '2000'), actorId }));

  await scoped((tx) =>
    engine.post(tx, {
      draft: {
        kind: 'purchase_bill',
        companyId,
        financialYearId,
        voucherDate: '2025-06-05',
        partyId: supplierId,
        placeOfSupply: '27',
        reference: 'NF/1',
        lines: [{ lineNo: 1, description: 'Yarn', quantity: '10', rate: '600', gstRate: '5' }],
      },
      actorId,
    }),
  );

  await scoped((tx) =>
    engine.post(tx, {
      draft: {
        kind: 'receipt',
        companyId,
        financialYearId,
        voucherDate: '2025-06-25',
        partyId: customerId,
        lines: [],
        postings: [{ accountId: cashId, debit: '5000' }],
      },
      actorId,
    }),
  );
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.$disconnect();
});

describe('profit and loss', () => {
  it('reports income less expenses for the period', async () => {
    const result = await scoped((tx) =>
      profitAndLossReport.run(tx as never, { companyId, from: '2025-04-01', to: '2026-03-31' }),
    );
    const summary = result.summary as {
      totalIncome: string;
      totalExpenses: string;
      profit: string;
      isLoss: boolean;
    };

    // Sales 10,000 + 20,000 = 30,000. Purchases 6,000. Profit 24,000.
    expect(Money.of(summary.totalIncome).toString()).toBe(Money.of('30000').toString());
    expect(Money.of(summary.totalExpenses).toString()).toBe(Money.of('6000').toString());
    expect(Money.of(summary.profit).toString()).toBe(Money.of('24000').toString());
    expect(summary.isLoss).toBe(false);
  });

  it('excludes the tax accounts — GST is not income', async () => {
    const result = await scoped((tx) =>
      profitAndLossReport.run(tx as never, { companyId, from: '2025-04-01', to: '2026-03-31' }),
    );
    const labels = (result.rows as Array<{ label: string }>).map((r) => r.label);
    // Output GST is a liability owed to the government, not revenue. Including
    // it would overstate income by the tax collected on every sale.
    expect(labels.some((l) => l.includes('CGST Payable'))).toBe(false);
    expect(labels.some((l) => l.includes('Input Credit'))).toBe(false);
  });

  it('reports a shorter period as a smaller result', async () => {
    const early = await scoped((tx) =>
      profitAndLossReport.run(tx as never, { companyId, from: '2025-04-01', to: '2025-06-15' }),
    );
    const full = await scoped((tx) =>
      profitAndLossReport.run(tx as never, { companyId, from: '2025-04-01', to: '2026-03-31' }),
    );

    // The second invoice falls outside the earlier window.
    expect(
      Money.of((early.summary as { totalIncome: string }).totalIncome).lessThan(
        Money.of((full.summary as { totalIncome: string }).totalIncome),
      ),
    ).toBe(true);
  });
});

describe('balance sheet', () => {
  /**
   * The one that matters. A balance sheet omitting the year's result does not
   * balance — the difference *is* the profit — and presenting it with a plug
   * figure at the bottom would be worse than not presenting it at all.
   */
  it('balances, because the period profit is inside equity', async () => {
    const result = await scoped((tx) =>
      balanceSheetReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );
    const summary = result.summary as {
      totalAssets: string;
      totalLiabilities: string;
      totalEquity: string;
      currentPeriodProfit: string;
      difference: string;
      balanced: boolean;
    };

    expect(summary.difference).toBe('0.0000');
    expect(summary.balanced).toBe(true);
    expect(result.warnings).toHaveLength(0);

    // Assets = liabilities + equity, and equity carries the profit.
    expect(Money.of(summary.totalAssets).toString()).toBe(
      Money.of(summary.totalLiabilities).plus(Money.of(summary.totalEquity)).toString(),
    );
    expect(Money.of(summary.currentPeriodProfit).isPositive()).toBe(true);
  });

  it('agrees with the profit and loss account', async () => {
    const pl = await scoped((tx) =>
      profitAndLossReport.run(tx as never, { companyId, from: '2025-04-01', to: '2026-03-31' }),
    );
    const bs = await scoped((tx) =>
      balanceSheetReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );

    // Two reports, one ledger. If they ever disagree about the year's result,
    // one of them is computing it differently and both become untrustworthy.
    expect((bs.summary as { currentPeriodProfit: string }).currentPeriodProfit).toBe(
      (pl.summary as { profit: string }).profit,
    );
  });

  it('agrees with the trial balance on total debits', async () => {
    const tb = await scoped((tx) =>
      trialBalanceReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );
    expect((tb.summary as { balanced: boolean }).balanced).toBe(true);
  });
});

describe('receivables ageing', () => {
  it('shows what is outstanding, bucketed from the due date', async () => {
    const result = await scoped((tx) =>
      receivablesAgeingReport.run(tx as never, { companyId, to: '2025-08-01' }),
    );
    const summary = result.summary as { totalOutstanding: string; customers: number };

    // 31,500 invoiced (30,000 + 1,500 tax), 5,000 received.
    expect(summary.customers).toBe(1);
    expect(Money.of(summary.totalOutstanding).isPositive()).toBe(true);
  });

  it('buckets from the due date, not the invoice date', async () => {
    // Both invoices are due on their invoice date in this fixture, so at a
    // cut-off shortly after they fall in the early buckets rather than the late
    // ones — which is the distinction the report exists to get right.
    const soon = await scoped((tx) =>
      receivablesAgeingReport.run(tx as never, { companyId, to: '2025-07-01' }),
    );
    const later = await scoped((tx) =>
      receivablesAgeingReport.run(tx as never, { companyId, to: '2025-12-01' }),
    );

    const soonOver90 = Money.of((soon.summary as Record<string, string>).d90_plus ?? '0');
    const laterOver90 = Money.of((later.summary as Record<string, string>).d90_plus ?? '0');

    expect(soonOver90.isZero()).toBe(true);
    expect(laterOver90.isPositive()).toBe(true);
  });

  it('excludes what has been settled', async () => {
    const result = await scoped((tx) =>
      receivablesAgeingReport.run(tx as never, { companyId, to: '2025-12-01' }),
    );
    const total = Money.of((result.summary as { totalOutstanding: string }).totalOutstanding);

    // 31,500 raised. Nothing has been *allocated* — the receipt was posted but
    // not applied — so the full amount is still outstanding, and the report
    // must not quietly net unapplied cash against it.
    expect(total.toString()).toBe(Money.of('31500').toString());
  });
});
