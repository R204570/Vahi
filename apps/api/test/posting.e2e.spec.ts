import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Money } from '@vahi/contracts';
import { PrismaClient } from '../generated/prisma/index.js';
import { OutboxService } from '../src/kernel/outbox/outbox.service.js';
import { VoucherTypeRegistry } from '../src/kernel/registry/voucher-type.registry.js';
import type { VoucherDraft } from '../src/kernel/registry/voucher-type.registry.js';
import { PostingEngine } from '../src/modules/ledger/application/posting-engine.service.js';
import { ChartOfAccountsResolver } from '../src/modules/ledger/infrastructure/chart-of-accounts.resolver.js';
import { NumberAllocator } from '../src/modules/ledger/infrastructure/number-allocator.js';
import { salesInvoiceType, creditNoteType } from '../src/modules/billing/domain/sales-invoice.type.js';
import { purchaseBillType } from '../src/modules/purchases/domain/purchase-bill.type.js';
import { CompanyProvisioner } from '../src/app/provisioning/company-provisioner.service.js';
import { trialBalanceReport } from '../src/modules/reporting/domain/trial-balance.report.js';

/**
 * The vertical slice, against a real PostgreSQL.
 *
 * Provisions a company, posts an invoice through the registry-driven engine,
 * and checks the things that actually matter: the journal balances, the tax
 * split is right, the number is gapless, the outbox row exists in the same
 * transaction, and a posted invoice cannot be edited.
 *
 * It runs as the application role, so row-level security is in force throughout
 * — a test that ran as the owner would prove considerably less.
 */

/**
 * No fallback connection strings. A default here would put a real password in a
 * public repository, and would let the suite quietly run against the wrong
 * database when the environment is not loaded.
 *
 *   npx dotenv -e .env -- npx vitest run --root apps/api
 */
/**
 * Prefers the dedicated test database, so a run cannot destroy a developer's
 * data and a fixture left behind cannot change what a later run measures.
 *
 *   npm run db:test:setup
 */
function required(testName: string, fallbackName: string): string {
  const value = process.env[testName] ?? process.env[fallbackName];
  if (!value) {
    throw new Error(
      `Neither ${testName} nor ${fallbackName} is set. Run the tests through ` +
        `npm test -w @vahi/api, and create the test database with npm run db:test:setup.`,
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

let orgId = '';
let companyId = '';
let financialYearId = '';
let customerId = '';
let supplierId = '';
const actorId = '00000000-0000-4000-8000-000000000001';

/** Runs `work` with the RLS scope set, exactly as the API does per request. */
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
  registry.register(creditNoteType);
  registry.register(purchaseBillType);

  // The organization is created by the owner: it predates any tenant scope.
  const org = await owner.organization.create({
    data: { legalName: `E2E Org ${Date.now()}`, encryptionKeyId: 'local/test' },
    select: { id: true },
  });
  orgId = org.id;

  const provisioner = new CompanyProvisioner(outbox);

  const provisioned = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${orgId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.company_id', '', true)`;
    return provisioner.provision(tx as never, {
      organizationId: orgId,
      legalName: 'Apex Textiles Pvt Ltd',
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
        gstin: '27AABCA1234A1Z5',
        stateCode: '27',
        legalName: 'Apex Textiles Pvt Ltd',
        isPrimary: true,
        address: {},
      },
    });

    // A party is a ledger account, so its statement is a ledger query.
    const group = await t.accountGroup.findFirstOrThrow({
      where: { companyId, name: 'Trade Receivables' },
      select: { id: true },
    });
    const account = await t.ledgerAccount.create({
      data: {
        companyId,
        groupId: group.id,
        code: 'D-0001',
        name: 'Sunrise Garments',
        accountKind: 'party',
      },
      select: { id: true },
    });
    const party = await t.party.create({
      data: {
        companyId,
        code: 'C-0001',
        name: 'Sunrise Garments',
        role: 'customer',
        gstin: '27AAACS1429B1ZL',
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
      data: {
        companyId,
        groupId: payables.id,
        code: 'C-0001',
        name: 'Nandi Fabrics',
        accountKind: 'party',
      },
      select: { id: true },
    });
    const supplier = await t.party.create({
      data: {
        companyId,
        code: 'S-0001',
        name: 'Nandi Fabrics',
        role: 'supplier',
        gstin: '29AAGCB7383J1Z4',
        stateCode: '29',
        ledgerAccountId: supplierAccount.id,
      },
      select: { id: true },
    });
    supplierId = supplier.id;
  });
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.$disconnect();
});

const draft = (over: Partial<VoucherDraft> = {}): VoucherDraft => ({
  kind: 'sales_invoice',
  companyId,
  financialYearId,
  voucherDate: '2025-06-15',
  partyId: customerId,
  placeOfSupply: '27',
  lines: [
    { lineNo: 1, description: 'Cotton fabric — 40s', quantity: '100', rate: '250', gstRate: '5' },
    { lineNo: 2, description: 'Polyester blend', quantity: '50', rate: '310', gstRate: '12' },
  ],
  ...over,
});

describe('provisioning', () => {
  it('gives a new company a complete chart of accounts', async () => {
    const count = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).ledgerAccount.count({ where: { companyId } }),
    );
    expect(count).toBeGreaterThan(25);
  });

  it('opens the current financial year and the two after it', async () => {
    const years = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).financialYear.findMany({
        where: { companyId },
        orderBy: { startsOn: 'asc' },
        select: { label: true },
      }),
    );
    expect(years.map((y) => y.label)).toEqual(['FY 2025-26', 'FY 2026-27', 'FY 2027-28']);
  });
});

describe('posting an invoice', () => {
  it('writes a balanced journal with the right intra-state split', async () => {
    const posted = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));

    // 100 × 250 = 25,000 at 5%; 50 × 310 = 15,500 at 12%.
    // Tax = 1,250 + 1,860 = 3,110. Total = 40,500 + 3,110 = 43,610.
    expect(posted.subtotal).toBe('40500.0000');
    expect(posted.taxTotal).toBe('3110.0000');
    expect(posted.grandTotal).toBe('43610.0000');
    expect(posted.number).toBe('INV/25-26/0001');

    const lines = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: posted.id },
        select: { debit: true, credit: true, account: { select: { code: true, name: true } } },
      }),
    );

    const debits = Money.sum(lines.map((l) => Money.of(l.debit.toString())));
    const credits = Money.sum(lines.map((l) => Money.of(l.credit.toString())));
    expect(debits.toString()).toBe(credits.toString());
    expect(debits.toString()).toBe('43610.0000');

    // Within Maharashtra, so CGST and SGST, never IGST.
    const codes = lines.map((l) => l.account.code);
    expect(codes).toContain('2210'); // CGST payable
    expect(codes).toContain('2211'); // SGST payable
    expect(codes).not.toContain('2212'); // IGST payable

    const cgst = lines.find((l) => l.account.code === '2210');
    const sgst = lines.find((l) => l.account.code === '2211');
    expect(cgst?.credit.toString()).toBe(sgst?.credit.toString());
  });

  it('charges IGST when the place of supply is another state', async () => {
    const posted = await scoped((tx) =>
      engine.post(tx, { draft: draft({ placeOfSupply: '29' }), actorId }),
    );

    const codes = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine
        .findMany({
          where: { voucherId: posted.id },
          select: { account: { select: { code: true } } },
        })
        .then((rows) => rows.map((r) => r.account.code)),
    );

    expect(codes).toContain('2212'); // IGST payable
    expect(codes).not.toContain('2210');
  });

  it('numbers invoices consecutively', async () => {
    const a = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));
    const b = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));

    const seqOf = (n: string) => Number(n.split('/').pop());
    expect(seqOf(b.number)).toBe(seqOf(a.number) + 1);
  });

  it('leaves no gap when a post fails after the number is drawn', async () => {
    const before = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));

    // A draft that passes validation but violates a database constraint: the
    // whole transaction unwinds, and the number must come back.
    await expect(
      scoped((tx) =>
        engine.post(tx, {
          draft: draft({ voucherDate: '2099-01-01' }),
          actorId,
        }),
      ),
    ).rejects.toThrow();

    const after = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));
    const seqOf = (n: string) => Number(n.split('/').pop());
    expect(seqOf(after.number)).toBe(seqOf(before.number) + 1);
  });

  it('records the event in the same transaction as the invoice', async () => {
    const posted = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));

    const event = await owner.outboxEvent.findFirst({
      where: { aggregateId: posted.id, eventType: 'ledger.VoucherPosted' },
      select: { payload: true, publishedAt: true },
    });

    expect(event).not.toBeNull();
    expect((event!.payload as { number: string }).number).toBe(posted.number);
  });

  it('refuses an invoice with no customer', async () => {
    await expect(
      scoped((tx) => engine.post(tx, { draft: draft({ partyId: null }), actorId })),
    ).rejects.toThrow(/customer/i);
  });

  it('refuses a negative quantity', async () => {
    await expect(
      scoped((tx) =>
        engine.post(tx, {
          draft: draft({
            lines: [{ lineNo: 1, description: 'x', quantity: '-1', rate: '100', gstRate: '18' }],
          }),
          actorId,
        }),
      ),
    ).rejects.toThrow(/more than zero/i);
  });

  it('will not let a posted invoice be edited', async () => {
    const posted = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));

    await expect(
      scoped(async (tx) => {
        const t = tx as unknown as PrismaClient;
        return t.$executeRaw`
          UPDATE ledger.vouchers SET grand_total = 1
           WHERE id = ${posted.id}::uuid AND voucher_date = '2025-06-15'`;
      }),
    ).rejects.toThrow(/immutable|cannot change/i);
  });

  it('will not post into a locked period', async () => {
    await scoped(async (tx) => {
      await (tx as unknown as PrismaClient).periodLock.create({
        data: {
          companyId,
          lockedFrom: new Date('2025-07-01'),
          lockedTo: new Date('2025-07-31'),
          reason: 'GSTR-3B filed',
          lockedBy: actorId,
        },
      });
    });

    await expect(
      scoped((tx) => engine.post(tx, { draft: draft({ voucherDate: '2025-07-10' }), actorId })),
    ).rejects.toThrow(/2025-07-10 is closed/);
  });
});

describe('a credit note', () => {
  it('reverses the customer balance', async () => {
    const invoice = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));

    const note = await scoped((tx) =>
      engine.post(tx, {
        draft: draft({
          kind: 'credit_note',
          supersedesId: invoice.id,
          lines: [
            { lineNo: 1, description: 'Cotton fabric — returned', quantity: '10', rate: '250', gstRate: '5' },
          ],
        }),
        actorId,
      }),
    );

    const lines = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: note.id },
        select: { debit: true, credit: true, account: { select: { code: true } } },
      }),
    );

    // The customer is credited on a credit note — the mirror of an invoice.
    const customerLine = lines.find((l) => l.account.code === 'D-0001');
    expect(customerLine).toBeDefined();
    expect(Money.of(customerLine!.credit.toString()).isPositive()).toBe(true);
    expect(Money.of(customerLine!.debit.toString()).isZero()).toBe(true);

    const debits = Money.sum(lines.map((l) => Money.of(l.debit.toString())));
    const credits = Money.sum(lines.map((l) => Money.of(l.credit.toString())));
    expect(debits.toString()).toBe(credits.toString());
  });

  it('insists on naming the invoice it adjusts', async () => {
    await expect(
      scoped((tx) => engine.post(tx, { draft: draft({ kind: 'credit_note' }), actorId })),
    ).rejects.toThrow(/link this credit note/i);
  });
});

describe('adding a document type at runtime (MOD-2)', () => {
  it('posts a synthetic voucher type with no change to the engine', async () => {
    /**
     * What MOD-2 is really asserting: the posting engine can post a document
     * type it has no knowledge of, given only a registry entry.
     *
     * `proforma` is used as the stand-in because it is a voucher kind that no
     * module registers — the engine has never seen it, there is no code path
     * anywhere that mentions it, and everything below is the new type's own
     * definition plus one registration call.
     *
     * A fully novel kind additionally needs its value in the `voucher_kind`
     * enum (TR-6.5 makes voucher kinds a fixed technical set, not a
     * customer-extensible one), which means a one-line `ALTER TYPE ... ADD
     * VALUE` migration and a client regeneration. That is schema, not engine:
     * the claim TR-3.2.2 makes — no change to the posting engine — holds either
     * way, and this test would catch it if it stopped holding.
     */
    const remove = registry.registerTransient({
      id: 'proforma',
      module: 'test',
      label: 'Synthetic voucher',
      numbering: { defaultPrefix: 'SYN/', padding: 4, resetPolicy: 'fy' },
      taxProfile: 'none',
      requiresParty: false,
      movesStock: false,
      gstBearing: false,
      partyDirection: 0,
      validate: () => [],
      toPostings: (context) => [
        { accountId: context.accounts.cash, amount: Money.of('5000'), side: 'debit' },
        { accountId: context.accounts.sales, amount: Money.of('5000'), side: 'credit' },
      ],
    });

    try {
      const posted = await scoped((tx) =>
        engine.post(tx, {
          draft: draft({
            kind: 'proforma',
            partyId: null,
            lines: [],
            postings: [
              { accountId: 'unused', debit: '5000' },
              { accountId: 'unused', credit: '5000' },
            ],
          }),
          actorId,
        }),
      );

      expect(posted.number).toMatch(/^SYN\/25-26\/\d{4}$/);

      const lines = await scoped(async (tx) =>
        (tx as unknown as PrismaClient).journalLine.findMany({
          where: { voucherId: posted.id },
          select: { debit: true, credit: true },
        }),
      );
      const debits = Money.sum(lines.map((l) => Money.of(l.debit.toString())));
      const credits = Money.sum(lines.map((l) => Money.of(l.credit.toString())));
      expect(debits.toString()).toBe('5000.0000');
      expect(debits.toString()).toBe(credits.toString());
    } finally {
      remove();
    }
  });
});

describe('the trial balance', () => {
  /**
   * PRD §5.1 makes this the exit criterion for R1: *a CA can audit a month of
   * entries and the trial balance ties*. Every constraint in the ledger exists
   * so that this comes out even, and until something computes it, none of that
   * is demonstrated to anyone who does not read SQL.
   */
  it('ties after everything this suite has posted', async () => {
    const result = await scoped((tx) =>
      trialBalanceReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );

    const summary = result.summary as {
      totalDebit: string;
      totalCredit: string;
      difference: string;
      balanced: boolean;
      accounts: number;
    };

    expect(summary.accounts).toBeGreaterThan(0);
    expect(summary.difference).toBe('0.0000');
    expect(summary.balanced).toBe(true);
    expect(summary.totalDebit).toBe(summary.totalCredit);
    expect(result.warnings).toHaveLength(0);
  });

  it('shows each account on one side only', async () => {
    const result = await scoped((tx) =>
      trialBalanceReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );

    // A figure in both columns for the same account is how a reader loses
    // confidence in the whole page.
    for (const row of result.rows as Array<{ code: string; debit: string; credit: string }>) {
      const bothSides = Number(row.debit) !== 0 && Number(row.credit) !== 0;
      expect(bothSides, `${row.code} has figures in both columns`).toBe(false);
    }
  });

  it('respects the as-of date', async () => {
    const early = await scoped((tx) =>
      trialBalanceReport.run(tx as never, { companyId, to: '2025-04-02' }),
    );
    const late = await scoped((tx) =>
      trialBalanceReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );

    expect(early.rows.length).toBeLessThan(late.rows.length);
    // Whatever the cut-off, it still has to tie.
    expect((early.summary as { balanced: boolean }).balanced).toBe(true);
  });

  it('still ties after a credit note reverses part of an invoice', async () => {
    const invoice = await scoped((tx) => engine.post(tx, { draft: draft(), actorId }));
    await scoped((tx) =>
      engine.post(tx, {
        draft: draft({
          kind: 'credit_note',
          supersedesId: invoice.id,
          lines: [
            { lineNo: 1, description: 'Returned', quantity: '5', rate: '250', gstRate: '5' },
          ],
        }),
        actorId,
      }),
    );

    const result = await scoped((tx) =>
      trialBalanceReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );
    expect((result.summary as { difference: string }).difference).toBe('0.0000');
  });
});

describe('purchase bills', () => {
  const bill = (over: Partial<VoucherDraft> = {}): VoucherDraft => ({
    kind: 'purchase_bill',
    companyId,
    financialYearId,
    voucherDate: '2025-06-20',
    partyId: supplierId,
    placeOfSupply: '27',
    // The supplier's number, not ours. GSTR-2B matches on it.
    reference: 'NF/2025/8841',
    lines: [{ lineNo: 1, description: 'Grey cloth', quantity: '200', rate: '180', gstRate: '5' }],
    ...over,
  });

  it('debits input credit rather than crediting output tax', async () => {
    const posted = await scoped((tx) => engine.post(tx, { draft: bill(), actorId }));

    const lines = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: posted.id },
        select: { debit: true, credit: true, account: { select: { code: true } } },
      }),
    );

    const codes = lines.map((l) => l.account.code);
    // 1410/1411 are input credit — an asset. 2210/2211 are output — a liability.
    // Confusing the two would double the GST liability in the return.
    expect(codes).toContain('1410');
    expect(codes).toContain('1411');
    expect(codes).not.toContain('2210');

    const input = lines.filter((l) => l.account.code.startsWith('141'));
    for (const line of input) {
      expect(Money.of(line.debit.toString()).isPositive()).toBe(true);
    }
  });

  it('credits the supplier, not the customer', async () => {
    const posted = await scoped((tx) => engine.post(tx, { draft: bill(), actorId }));
    const lines = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: posted.id },
        select: { debit: true, credit: true, account: { select: { code: true } } },
      }),
    );

    const supplierLine = lines.find((l) => l.account.code === 'C-0001');
    expect(supplierLine).toBeDefined();
    expect(Money.of(supplierLine!.credit.toString()).isPositive()).toBe(true);
    expect(Money.of(supplierLine!.debit.toString()).isZero()).toBe(true);
  });

  it('insists on the supplier bill number', async () => {
    await expect(
      scoped((tx) => engine.post(tx, { draft: bill({ reference: '' }), actorId })),
    ).rejects.toThrow(/GSTR-2B/i);
  });

  /**
   * The one people get wrong. Under reverse charge the supplier charges no tax:
   * the recipient owes it *and* may claim it back. Booking only the credit
   * understates the liability; booking only the liability costs the customer
   * money they were entitled to. Both legs, always.
   */
  it('books both legs of a reverse-charge supply', async () => {
    const posted = await scoped((tx) =>
      engine.post(tx, { draft: bill({ isReverseCharge: true }), actorId }),
    );

    const lines = await scoped(async (tx) =>
      (tx as unknown as PrismaClient).journalLine.findMany({
        where: { voucherId: posted.id },
        select: { debit: true, credit: true, account: { select: { code: true } } },
      }),
    );

    const codes = lines.map((l) => l.account.code);
    expect(codes, 'input credit leg missing').toContain('1410');
    expect(codes, 'output liability leg missing').toContain('2210');

    const inputTax = Money.sum(
      lines.filter((l) => l.account.code.startsWith('141')).map((l) => Money.of(l.debit.toString())),
    );
    const outputTax = Money.sum(
      lines.filter((l) => l.account.code.startsWith('221')).map((l) => Money.of(l.credit.toString())),
    );
    // Equal and opposite: no cash effect, two figures the department reads.
    expect(inputTax.toString()).toBe(outputTax.toString());
    expect(inputTax.isZero()).toBe(false);

    // The supplier is owed the taxable value only — they charged no tax.
    // Compared as Money: Prisma's Decimal renders 36000, the ledger scale is
    // 36000.0000, and they are the same amount.
    const supplierLine = lines.find((l) => l.account.code === 'C-0001');
    expect(Money.of(supplierLine!.credit.toString()).toString()).toBe(
      Money.of('36000').toString(), // 200 × 180, no tax charged
    );
  });

  it('leaves the trial balance tying', async () => {
    await scoped((tx) => engine.post(tx, { draft: bill(), actorId }));
    await scoped((tx) => engine.post(tx, { draft: bill({ isReverseCharge: true }), actorId }));

    const result = await scoped((tx) =>
      trialBalanceReport.run(tx as never, { companyId, to: '2026-03-31' }),
    );
    expect((result.summary as { difference: string }).difference).toBe('0.0000');
    expect((result.summary as { balanced: boolean }).balanced).toBe(true);
  });
});
