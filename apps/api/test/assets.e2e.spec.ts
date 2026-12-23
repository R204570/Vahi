import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Money } from '@vahi/contracts';
import { PrismaClient } from '../generated/prisma/index.js';
import type { TenantClient } from '../src/kernel/db/tenant-db.service.js';
import { OutboxService } from '../src/kernel/outbox/outbox.service.js';
import { VoucherTypeRegistry } from '../src/kernel/registry/voucher-type.registry.js';
import { CompanyProvisioner } from '../src/app/provisioning/company-provisioner.service.js';
import { AssetService, type AssetInput } from '../src/modules/assets/application/asset.service.js';
import { DepreciationService } from '../src/modules/assets/application/depreciation.service.js';
import { loadAsset, loadRegister } from '../src/modules/assets/application/register.js';
import { fixedAssetsReport, taxDepreciationReport } from '../src/modules/assets/application/reports.js';
import { assetDetail, taxYear } from '../src/modules/assets/application/views.js';
import { depreciationType } from '../src/modules/assets/domain/depreciation.type.js';
import { PostingEngine } from '../src/modules/ledger/application/posting-engine.service.js';
import { journalType, openingBalanceType } from '../src/modules/ledger/domain/direct.types.js';
import { ChartOfAccountsResolver } from '../src/modules/ledger/infrastructure/chart-of-accounts.resolver.js';
import { NumberAllocator } from '../src/modules/ledger/infrastructure/number-allocator.js';
import { purchaseBillType } from '../src/modules/purchases/domain/purchase-bill.type.js';
import { balanceSheetReport } from '../src/modules/reporting/domain/balance-sheet.report.js';

/**
 * An asset's whole life against a real database: bought, worn, sold, corrected.
 *
 * The figure that matters most is the one no single step produces — that after
 * all of it the register, the ledger and the balance sheet still agree.
 */

function required(testName: string, fallbackName: string): string {
  const value = process.env[testName] ?? process.env[fallbackName];
  if (!value) throw new Error(`Neither ${testName} nor ${fallbackName} is set.`);
  return value;
}

const prisma = new PrismaClient({ datasourceUrl: required('TEST_APP_DATABASE_URL', 'APP_DATABASE_URL') });
const owner = new PrismaClient({ datasourceUrl: required('TEST_DATABASE_URL', 'DATABASE_URL') });

const types = new VoucherTypeRegistry();
for (const type of [purchaseBillType, journalType, openingBalanceType, depreciationType]) types.register(type);
const outbox = new OutboxService();
const engine = new PostingEngine(types, new ChartOfAccountsResolver(), new NumberAllocator(), outbox);
const depreciation = new DepreciationService(engine);
const assets = new AssetService(engine, depreciation);

const actorId = '00000000-0000-4000-8000-000000000003';

interface Company {
  orgId: string;
  id: string;
  years: Map<string, string>;
  account: Map<string, string>;
  supplierId: string;
}

async function scoped<T>(company: Pick<Company, 'orgId' | 'id'>, work: (tx: TenantClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${company.orgId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.company_id', ${company.id}, true)`;
    await tx.$executeRaw`SELECT set_config('app.user_id', ${actorId}, true)`;
    return work(tx as never);
  });
}

async function newCompany(name: string): Promise<Company> {
  const org = await owner.organization.create({
    data: { legalName: `${name} ${Date.now()}`, encryptionKeyId: 'local/test' },
    select: { id: true },
  });
  const { companyId } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${org.id}, true)`;
    await tx.$executeRaw`SELECT set_config('app.company_id', '', true)`;
    return new CompanyProvisioner(outbox).provision(tx as never, {
      organizationId: org.id,
      legalName: name,
      entityType: 'private_limited',
      booksBeginOn: '2025-04-01',
      actorId,
    });
  });
  const base = { orgId: org.id, id: companyId };
  return scoped(base, async (tx) => {
    const years = await tx.financialYear.findMany({ where: { companyId } });
    const accounts = await tx.ledgerAccount.findMany({ where: { companyId } });
    const group = await tx.accountGroup.findFirstOrThrow({ where: { companyId, name: 'Trade Payables' } });
    const payable = await tx.ledgerAccount.create({
      data: { companyId, groupId: group.id, code: 'C-0001', name: 'Dell India', accountKind: 'party' },
    });
    const supplier = await tx.party.create({
      data: { companyId, code: 'S-1', name: 'Dell India', role: 'supplier', stateCode: '27', ledgerAccountId: payable.id },
    });
    return {
      ...base,
      years: new Map(years.map((y) => [y.label, y.id])),
      account: new Map(accounts.map((a) => [a.code, a.id])),
      supplierId: supplier.id,
    };
  });
}

let co: Company;
let other: Company;

const balance = (code: string, asOf?: string) =>
  scoped(co, async (tx) => (await engine.balanceOf(tx, co.id, co.account.get(code)!, asOf)).balance);

const input = (over: Partial<AssetInput>): AssetInput => ({
  name: 'Thing',
  identifier: null,
  category: 'furniture',
  acquiredOn: '2025-04-01',
  putToUseOn: '2025-04-01',
  cost: '100000',
  residualValue: null,
  lifeYears: null,
  method: 'slm',
  source: { kind: 'direct', accountId: co.account.get('1100')! },
  ...over,
});
const create = (over: Partial<AssetInput>) =>
  scoped(co, (tx) => assets.create(tx, co.id, input(over), actorId));
const run = (to: string) => scoped(co, (tx) => depreciation.run(tx, co.id, to, actorId));

const bill = (code: string, rate: string, itcEligible: boolean, date = '2025-10-01') =>
  scoped(co, (tx) =>
    engine.post(tx, {
      actorId,
      draft: {
        kind: 'purchase_bill',
        companyId: co.id,
        financialYearId: co.years.get('FY 2025-26')!,
        voucherDate: date,
        partyId: co.supplierId,
        placeOfSupply: '27',
        reference: `B-${code}`,
        lines: [
          {
            lineNo: 1,
            description: 'Bought',
            quantity: '1',
            rate,
            gstRate: '18',
            ledgerAccountId: co.account.get(code)!,
            itcEligible,
          },
        ],
      },
    }),
  );

const ids: Record<string, string> = {};

beforeAll(async () => {
  co = await newCompany('Asset Test Co');
  other = await newCompany('Nosy Neighbour');
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.$disconnect();
});

describe('buying', () => {
  it('books a bill line to the account it names, and leaves Purchases alone', async () => {
    await bill('1540', '60000', true);
    expect(await balance('1540')).toBe('60000.0000');
    expect(await balance('5000')).toBe('0.0000');
    expect(await balance('1410')).toBe('5400.0000');
  });

  it('adds GST that cannot be claimed to the cost, not to input credit', async () => {
    await bill('1550', '500000', false);
    expect(await balance('1550')).toBe('590000.0000');
    // Unchanged from the laptop: the car added no credit.
    expect(await balance('1410')).toBe('5400.0000');
    const lines = await scoped(co, (tx) => assets.billLines(tx, co.id));
    expect(lines.map((l) => [l.accountCode, l.remaining])).toEqual(
      expect.arrayContaining([['1550', '590000.0000'], ['1540', '60000.0000']]),
    );
  });

  it('adds an asset from the bill without posting it twice, and only once', async () => {
    const [line] = (await scoped(co, (tx) => assets.billLines(tx, co.id))).filter((l) => l.accountCode === '1540');
    const from = { source: { kind: 'bill', lineId: line!.id } as const, category: 'computers', acquiredOn: '2025-10-01', putToUseOn: '2025-10-01' };

    await expect(create({ ...from, cost: '60001' })).rejects.toThrow(/Only ₹60000.00/);
    await expect(create({ ...from, cost: '60000', category: 'furniture' })).rejects.toThrow(/Computers/);
    ids.laptop = (await create({ ...from, name: 'Laptop', cost: '60000' })).id;
    expect(await balance('1540')).toBe('60000.0000');
    await expect(create({ ...from, cost: '1' })).rejects.toThrow(/nothing left/);
  });

  it('posts a direct purchase against the bank', async () => {
    ids.desk = (await create({ name: 'Desks' })).id;
    expect(await balance('1530')).toBe('100000.0000');
    expect(await balance('1100')).toBe('-100000.0000');
    await expect(
      create({ source: { kind: 'direct', accountId: co.account.get('4000')! } }),
    ).rejects.toThrow(/cash or bank/);
  });

  it('brings in an older asset with its wear, against capital', async () => {
    const old = {
      name: 'Lathe',
      category: 'machinery',
      acquiredOn: '2022-04-01',
      putToUseOn: '2022-04-01',
      cost: '300000',
    };
    await expect(
      create({ ...old, source: { kind: 'opening', accumulated: '57000', taxValue: null } }),
    ).rejects.toThrow(/last income-tax return/);
    ids.lathe = (
      await create({ ...old, source: { kind: 'opening', accumulated: '57000', taxValue: '184237.50' } })
    ).id;
    expect(await balance('1520')).toBe('300000.0000');
    expect(await balance('1590')).toBe('-57000.0000');
    expect(await balance('3000')).toBe('243000.0000');
  });
});

describe('charging', () => {
  let first: { id: string; total: string };

  it('charges each asset for the days it was used, in one entry', async () => {
    first = await run('2026-03-31');
    // Laptop: 57,000 over 3 years, 182 of 365 days. Desks 9,500. Lathe 19,000.
    expect(first.total).toBe('37973.9700');
    expect(await balance('6500')).toBe('37973.9700');
    expect(await balance('1590')).toBe('-94973.9700');
  });

  it('refuses the same period again, and a day that has not come', async () => {
    await expect(run('2026-03-31')).rejects.toThrow(/already charged up to 31 Mar 2026/);
    await expect(run('2026-01-31')).rejects.toThrow(/already charged/);
    await expect(run('2099-03-31')).rejects.toThrow(/not come yet/);
  });

  it('undoes a run completely, and asks for the missed year before the next', async () => {
    await scoped(co, (tx) => depreciation.undo(tx, co.id, first.id, actorId));
    expect(await balance('6500')).toBe('0.0000');
    expect(await balance('1590')).toBe('-57000.0000');
    await expect(scoped(co, (tx) => depreciation.undo(tx, co.id, first.id, actorId))).rejects.toThrow(/already been undone/);

    await expect(run('2026-06-30')).rejects.toThrow(/up to 31 Mar 2026 first/);
    expect((await run('2026-03-31')).total).toBe('37973.9700');
  });

  it('charges in instalments that add up to the year', async () => {
    const june = await run('2026-06-30');
    const sept = await run('2026-09-30');
    const desk = await scoped(co, (tx) => loadAsset(tx, co.id, ids.desk!));
    // Half a year of 9,500 by days: 91 and then 92 of 365, on top of 9,500.
    expect(desk.posted.toString()).toBe(
      Money.of('9500').times(183).dividedBy(365).round(2).plus(Money.of('9500')).toString(),
    );
    await expect(scoped(co, (tx) => depreciation.undo(tx, co.id, june.id, actorId))).rejects.toThrow(
      /later run first: the one up to 30 Sep 2026/,
    );
    expect(sept.total).not.toBe('0.0000');
  });

  it('is refused by the database when a line would be rewritten', async () => {
    await expect(
      scoped(co, (tx) => tx.$executeRaw`UPDATE ledger.depreciation_lines SET depreciation = 1`),
    ).rejects.toThrow(/permission denied/);
    await expect(scoped(co, (tx) => tx.$executeRaw`DELETE FROM ledger.assets`)).rejects.toThrow(/permission denied/);
  });
});

describe('selling', () => {
  it('refuses a day already charged past, then posts the wear, the money and the loss', async () => {
    const sell = (on: string) =>
      scoped(co, (tx) =>
        assets.dispose(
          tx,
          co.id,
          ids.desk!,
          { on, value: '70000', reference: null, proceeds: { kind: 'account', accountId: co.account.get('1000')! } },
          actorId,
        ),
      );
    await expect(sell('2026-09-01')).rejects.toThrow(/charged up to 30 Sep 2026/);

    const sold = await sell('2026-10-31');
    // 214 of 365 days of the second year: 100000 − 9500 − 5569.86 = 84930.14
    expect(sold.gain).toBe('-14930.1400');
    expect(await balance('1530')).toBe('0.0000');
    expect(await balance('1000')).toBe('70000.0000');
    expect(await balance('6550')).toBe('14930.1400');
  });

  it('can be undone, and scrapping needs no account', async () => {
    await scoped(co, (tx) => assets.undoDisposal(tx, co.id, ids.desk!, actorId));
    expect(await balance('1530')).toBe('100000.0000');
    expect(await balance('6550')).toBe('0.0000');

    const scrapped = await scoped(co, (tx) =>
      assets.dispose(tx, co.id, ids.desk!, { on: '2026-10-31', value: '0', reference: null, proceeds: null }, actorId),
    );
    expect(scrapped.gain).toBe('-84930.1400');
  });

  it('will not lift a run out from under a sale', async () => {
    const last = await scoped(co, (tx) => depreciation.lastRun(tx, co.id));
    await expect(scoped(co, (tx) => depreciation.undo(tx, co.id, last!.id, actorId))).rejects.toThrow(
      /Undo the sale first/,
    );
  });
});

describe('correcting', () => {
  it('removes a mistake and its entry, but not something already depreciated', async () => {
    const mistake = await create({ name: 'Typo', acquiredOn: '2026-10-05', putToUseOn: null, cost: '5' });
    const before = await balance('1530');
    await scoped(co, (tx) => assets.remove(tx, co.id, mistake.id, actorId));
    expect(Money.of(before).minus(Money.of(await balance('1530'))).toString()).toBe('5.0000');
    await expect(scoped(co, (tx) => assets.remove(tx, co.id, ids.lathe!, actorId))).rejects.toThrow(/Undo that run/);
  });
});

describe('the figures as a whole', () => {
  it('keeps the register, the ledger and the balance sheet in agreement', async () => {
    const report = (to: string) => scoped(co, (tx) => fixedAssetsReport.run(tx, { companyId: co.id, to }));

    // The car's bill is booked and nobody has added the car: it has to say so.
    expect((await report('2026-12-01')).warnings?.[0]).toMatch(/₹590000.00 more/);

    const [car] = await scoped(co, (tx) => assets.billLines(tx, co.id));
    ids.car = (
      await create({
        name: 'Car',
        category: 'vehicles',
        acquiredOn: '2025-10-01',
        putToUseOn: '2025-10-05',
        cost: '590000',
        method: 'wdv',
        source: { kind: 'bill', lineId: car!.id },
      })
    ).id;

    for (const to of ['2025-04-30', '2026-03-31', '2026-06-30', '2026-12-01']) {
      expect((await report(to)).warnings, to).toEqual([]);
      const sheet = await scoped(co, (tx) => balanceSheetReport.run(tx, { companyId: co.id, to }));
      expect(sheet.summary?.balanced, to).toBe(true);
    }

    const total = (await report('2026-12-01')).rows.at(-1)!;
    expect(total.disposals).toBe('100000.0000');
    expect(total.closingCost).toBe('950000.0000');
  });

  it('works out the tax figure from the same register, and posts none of it', async () => {
    const vouchers = () => scoped(co, (tx) => tx.voucher.count());
    const before = await vouchers();
    const year = await scoped(co, async (tx) => taxYear(await loadRegister(tx, co.id), 2025));
    const block = (label: string) => year.blocks.find((b) => b.label === label)!;

    // Lathe brought in at 1,84,237.50; the car's 178 days is half the rate.
    expect(block('Plant and machinery · 15%').opening).toBe('184237.5000');
    expect(block('Plant and machinery · 15%').additionsHalfRate).toBe('590000.0000');
    expect(block('Plant and machinery · 15%').depreciation).toBe('71885.6300');
    // Laptop, 1 October: 182 days, so the whole 40%.
    expect(block('Plant and machinery · 40%').depreciation).toBe('24000.0000');
    expect(block('Furniture and fittings · 10%').depreciation).toBe('10000.0000');
    expect(await vouchers()).toBe(before);

    // The desks were scrapped, and they were the whole block.
    const next = await scoped(co, (tx) => taxDepreciationReport.run(tx, { companyId: co.id, to: '2026-12-01' }));
    expect(next.warnings?.join()).toMatch(/Furniture and fittings · 10%: .*loss of ₹90000.00/);
  });

  it('suggests additional depreciation and applies it only when accepted', async () => {
    const machine = await create({
      name: 'Press',
      category: 'machinery',
      acquiredOn: '2026-05-01',
      putToUseOn: '2026-05-01',
      cost: '200000',
    });
    const plant = () =>
      scoped(co, async (tx) =>
        taxYear(await loadRegister(tx, co.id), 2026).blocks.find((b) => b.label === 'Plant and machinery · 15%')!,
      );
    const detail = await scoped(co, async (tx) => assetDetail(await loadAsset(tx, co.id, machine.id)));
    expect(detail.additional).toEqual({ accepted: false, firstYear: '40000.0000', secondYear: null });
    expect((await plant()).additionalDepreciation).toBe('0.0000');

    await scoped(co, (tx) => assets.setAdditional(tx, co.id, machine.id, true, actorId));
    expect((await plant()).additionalDepreciation).toBe('40000.0000');
    await expect(
      scoped(co, (tx) => assets.setAdditional(tx, co.id, ids.lathe!, true, actorId)),
    ).rejects.toThrow(/only for new machinery/);
  });

  it('shows another company nothing', async () => {
    expect(await scoped(other, (tx) => tx.asset.count())).toBe(0);
    expect(await scoped(other, (tx) => tx.depreciationRun.count())).toBe(0);
    expect(await scoped(other, (tx) => tx.depreciationLine.count())).toBe(0);
    await expect(scoped(other, (tx) => loadAsset(tx, co.id, ids.lathe!))).rejects.toThrow(/could not be found/);
    await expect(
      scoped(other, (tx) => assets.dispose(tx, other.id, ids.lathe!, { on: '2026-12-01', value: '0', reference: null, proceeds: null }, actorId)),
    ).rejects.toThrow(/could not be found/);
  });
});
