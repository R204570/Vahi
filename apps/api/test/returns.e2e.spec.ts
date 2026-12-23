import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Money } from '@vahi/contracts';
import { PrismaClient } from '../generated/prisma/index.js';
import type { TenantClient } from '../src/kernel/db/tenant-db.service.js';
import { OutboxService } from '../src/kernel/outbox/outbox.service.js';
import { VoucherTypeRegistry, type VoucherDraft } from '../src/kernel/registry/voucher-type.registry.js';
import { CompanyProvisioner } from '../src/app/provisioning/company-provisioner.service.js';
import { creditNoteType, salesInvoiceType } from '../src/modules/billing/domain/sales-invoice.type.js';
import { PostingEngine } from '../src/modules/ledger/application/posting-engine.service.js';
import { ChartOfAccountsResolver } from '../src/modules/ledger/infrastructure/chart-of-accounts.resolver.js';
import { NumberAllocator } from '../src/modules/ledger/infrastructure/number-allocator.js';
import { purchaseBillType } from '../src/modules/purchases/domain/purchase-bill.type.js';
import { ReturnsService } from '../src/modules/returns/application/returns.service.js';

/**
 * The returns against a real ledger. One question matters above the rest: does
 * the GST on the form equal the GST in the tax accounts?
 */

function required(testName: string, fallbackName: string): string {
  const value = process.env[testName] ?? process.env[fallbackName];
  if (!value) throw new Error(`Neither ${testName} nor ${fallbackName} is set.`);
  return value;
}

const prisma = new PrismaClient({ datasourceUrl: required('TEST_APP_DATABASE_URL', 'APP_DATABASE_URL') });
const owner = new PrismaClient({ datasourceUrl: required('TEST_DATABASE_URL', 'DATABASE_URL') });
const types = new VoucherTypeRegistry();
for (const type of [salesInvoiceType, creditNoteType, purchaseBillType]) types.register(type);
const outbox = new OutboxService();
const engine = new PostingEngine(types, new ChartOfAccountsResolver(), new NumberAllocator(), outbox);
const returns = new ReturnsService();
const actorId = '00000000-0000-4000-8000-000000000004';

let orgId: string;
let companyId: string;
let financialYearId: string;
const party: Record<string, string> = {};
const account = new Map<string, string>();

async function scoped<T>(work: (tx: TenantClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${orgId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
    return work(tx as never);
  });
}

type Line = Partial<VoucherDraft['lines'][number]>;
const post = (kind: string, who: string, date: string, place: string, line: Line, over: Partial<VoucherDraft> = {}) =>
  scoped((tx) =>
    engine.post(tx, {
      actorId,
      draft: {
        kind,
        companyId,
        financialYearId,
        voucherDate: date,
        partyId: party[who]!,
        placeOfSupply: place,
        reference: kind === 'purchase_bill' ? `S-${date}` : null,
        lines: [{ lineNo: 1, description: 'Cloth', hsnCode: '5208', uqc: 'MTR', quantity: '1', rate: '1000', gstRate: '18', ...line }],
        ...over,
      },
    }),
  );
const prepare = (month: string) =>
  scoped(async (tx) => {
    const result = await returns.prepare(tx, companyId, month, null);
    if (!result.registration) throw new Error('no GSTIN');
    return result;
  });

beforeAll(async () => {
  const org = await owner.organization.create({
    data: { legalName: `Returns Co ${Date.now()}`, encryptionKeyId: 'local/test' },
    select: { id: true },
  });
  orgId = org.id;
  ({ companyId } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${orgId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.company_id', '', true)`;
    return new CompanyProvisioner(outbox).provision(tx as never, {
      organizationId: orgId,
      legalName: 'Returns Co',
      entityType: 'private_limited',
      booksBeginOn: '2025-04-01',
      actorId,
    });
  }));
  await scoped(async (tx) => {
    financialYearId = (await tx.financialYear.findFirstOrThrow({ where: { companyId, label: 'FY 2025-26' } })).id;
    for (const a of await tx.ledgerAccount.findMany({ where: { companyId } })) account.set(a.code, a.id);
    await tx.gstRegistration.create({
      data: { companyId, gstin: '27AAPFU0939F1ZV', stateCode: '27', legalName: 'Returns Co', isPrimary: true, address: {} },
    });
    const groups = await tx.accountGroup.findMany({ where: { companyId } });
    const people = [
      ['business', 'customer', '29AAGCB7383J1Z4', 'Trade Receivables'],
      ['consumer', 'customer', null, 'Trade Receivables'],
      ['supplier', 'supplier', '27AAPFU0939F1ZV', 'Trade Payables'],
    ] as const;
    for (const [index, [name, role, gstin, groupName]] of people.entries()) {
      const ledger = await tx.ledgerAccount.create({
        data: { companyId, groupId: groups.find((g) => g.name === groupName)!.id, code: `P-${index}`, name, accountKind: 'party' },
      });
      party[name] = (
        await tx.party.create({
          data: { companyId, code: `P-${index}`, name, role, gstin, stateCode: gstin?.slice(0, 2) ?? '27', ledgerAccountId: ledger.id },
        })
      ).id;
    }
  });

  await post('sales_invoice', 'business', '2025-08-04', '29', { rate: '100000' });
  const small = await post('sales_invoice', 'consumer', '2025-08-31', '27', { rate: '20000' });
  await post('sales_invoice', 'consumer', '2025-08-06', '29', { rate: '200000' });
  await post('credit_note', 'consumer', '2025-08-31', '27', { rate: '5000' }, { supersedesId: small.id });
  await post('purchase_bill', 'supplier', '2025-08-10', '27', { rate: '50000' });
  await post('purchase_bill', 'supplier', '2025-08-11', '27', { rate: '30000', itcEligible: false });
  await post('purchase_bill', 'supplier', '2025-08-12', '27', { rate: '10000' }, { isReverseCharge: true });
  // The day after the period: must not appear.
  await post('sales_invoice', 'business', '2025-09-01', '29', { rate: '7' });
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.$disconnect();
});

describe('a month of returns', () => {
  it('agrees with the tax accounts in the ledger', async () => {
    const { gstr3b } = await prepare('2025-08');
    const box = (id: string, row: number) => gstr3b.tables.find((t) => t.id === id)!.rows[row]!;
    const sum = (row: Record<string, string>) =>
      Money.sum([row.igst!, row.cgst!, row.sgst!].map((v) => Money.of(v))).toString();

    const movement = await scoped((tx) =>
      tx.$queryRaw<Array<{ code: string; net: string }>>`
        SELECT a.code, SUM(j.credit - j.debit)::TEXT AS net
          FROM ledger.journal_lines j JOIN masters.ledger_accounts a ON a.id = j.account_id
         WHERE j.company_id = ${companyId}::uuid AND a.account_kind = 'tax'
           AND j.voucher_date BETWEEN '2025-08-01' AND '2025-08-31'
         GROUP BY a.code`,
    );
    const net = (test: (value: Money) => boolean) =>
      Money.sum(movement.map((m) => Money.of(m.net)).filter(test)).abs().toString();

    const output = Money.of(sum(box('3.1', 0))).plus(Money.of(sum(box('3.1', 3)))).toString();
    // 18,000 + 3,600 + 36,000 − 900 on sales, and 1,800 of reverse charge.
    expect(output).toBe('58500.0000');
    expect(output).toBe(net((v) => v.isPositive()));
    expect(sum(box('4', 3))).toBe('10800.0000');
    expect(sum(box('4', 3))).toBe(net((v) => v.isNegative()));
  });

  it('files each sale under its own table, to the last day of the month', async () => {
    const { gstr1, period } = await prepare('2025-08');
    expect(period).toMatchObject({ from: '2025-08-01', to: '2025-08-31', label: 'August 2025' });
    const rows = (id: string) => gstr1.find((t) => t.id === id)!.rows;
    expect(rows('b2b')).toHaveLength(1);
    expect(rows('b2cl')).toHaveLength(1);
    expect(rows('b2cs')).toMatchObject([{ taxable: '15000.0000' }]);
    expect(rows('docs').map((r) => [r.name, r.count])).toEqual([['Invoices', '3'], ['Credit notes', '1']]);
  });

  it('takes three months together for a quarterly filer', async () => {
    await scoped((tx) => tx.gstRegistration.updateMany({ where: { companyId }, data: { filingFrequency: 'qrmp' } }));
    const { period, gstr1 } = await prepare('2025-08');
    expect(period).toMatchObject({ from: '2025-07-01', to: '2025-09-30', label: 'July to September 2025' });
    expect(gstr1.find((t) => t.id === 'b2b')!.rows).toHaveLength(2);
    await scoped((tx) => tx.gstRegistration.updateMany({ where: { companyId }, data: { filingFrequency: 'monthly' } }));
  });
});

describe('closing a filed month', () => {
  const august = { from: '2025-08-01', to: '2025-08-31' };

  it('refuses entries dated in it, until somebody reopens it and says why', async () => {
    await scoped((tx) => returns.close(tx, companyId, august, actorId));
    expect((await prepare('2025-08')).closed).not.toBeNull();
    await expect(scoped((tx) => returns.close(tx, companyId, august, actorId))).rejects.toThrow(/already closed/);

    await expect(post('sales_invoice', 'consumer', '2025-08-15', '27', {})).rejects.toThrow(/2025-08-15 is closed/);
    await post('sales_invoice', 'consumer', '2025-09-02', '27', {});

    const { closed } = await prepare('2025-08');
    await scoped((tx) => returns.reopen(tx, companyId, closed!.id, 'Missed an invoice', actorId));
    await post('sales_invoice', 'consumer', '2025-08-15', '27', {});
    expect((await prepare('2025-08')).closed).toBeNull();
  });

  it('will not close a period that is still running', async () => {
    await expect(
      scoped((tx) => returns.close(tx, companyId, { from: '2099-01-01', to: '2099-01-31' }, actorId)),
    ).rejects.toThrow(/not over yet/);
  });
});
