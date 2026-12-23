import {
  financialYearOf,
  Money,
  todayInIst,
  type IsoDate,
} from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import type { ReportDefinition } from '../../../kernel/registry/report.registry.js';
import { SYSTEM_ACCOUNT_CODES } from '../../ledger/contracts/accounts.js';
import { loadRegister, type RegisteredAsset } from './register.js';
import { taxYear } from './views.js';

const FIXED_ASSET_CODES = [
  SYSTEM_ACCOUNT_CODES.land,
  SYSTEM_ACCOUNT_CODES.buildings,
  SYSTEM_ACCOUNT_CODES.plantMachinery,
  SYSTEM_ACCOUNT_CODES.furniture,
  SYSTEM_ACCOUNT_CODES.computers,
  SYSTEM_ACCOUNT_CODES.vehicles,
  SYSTEM_ACCOUNT_CODES.officeEquipment,
  SYSTEM_ACCOUNT_CODES.accumulatedDepreciation,
  SYSTEM_ACCOUNT_CODES.intangibles,
  SYSTEM_ACCOUNT_CODES.accumulatedAmortisation,
];

const zero = Money.zero();

/** One asset's part in the year: the columns of the Schedule III note. */
function movement(asset: RegisteredAsset, from: IsoDate, to: IsoDate) {
  if (asset.enteredOn > to) return null;
  const gone = asset.disposal && asset.disposal.on <= to ? asset.disposal : null;
  if (gone && gone.on < from) return null;

  // Something brought in from older books was already owned, whatever day these
  // books happened to open, so it is never an addition.
  const owned = asset.opening !== null || asset.enteredOn < from;
  const chargedIn = (start: IsoDate, end: IsoDate) =>
    Money.sum(asset.charges.filter((c) => c.to >= start && c.to <= end).map((c) => c.amount));

  const openingWritten = (asset.opening?.accumulated ?? zero).plus(
    Money.sum(asset.charges.filter((c) => c.to < from).map((c) => c.amount)),
  );
  const charge = chargedIn(from, to).plus(gone?.depreciation ?? zero);
  const writtenBack = gone ? openingWritten.plus(charge) : zero;

  return {
    openingCost: owned ? asset.cost : zero,
    additions: owned ? zero : asset.cost,
    disposals: gone ? asset.cost : zero,
    closingCost: gone ? zero : asset.cost,
    openingWritten,
    charge,
    writtenBack,
    closingWritten: gone ? zero : openingWritten.plus(charge),
  };
}

type Movement = NonNullable<ReturnType<typeof movement>>;
const KEYS = [
  'openingCost', 'additions', 'disposals', 'closingCost',
  'openingWritten', 'charge', 'writtenBack', 'closingWritten',
] as const satisfies ReadonlyArray<keyof Movement>;

const total = (rows: readonly Movement[]) =>
  Object.fromEntries(KEYS.map((key) => [key, Money.sum(rows.map((row) => row[key]))])) as unknown as Movement;

const cells = (row: Movement) => ({
  ...Object.fromEntries(KEYS.map((key) => [key, row[key].toString()])),
  net: row.closingCost.minus(row.closingWritten).toString(),
});

export const fixedAssetsReport: ReportDefinition = {
  id: 'fixed-assets',
  module: 'assets',
  title: 'Fixed assets',
  description: 'What you own, what was added and sold this year, and what has been written off.',
  group: 'Financial',
  permission: 'report:read',
  period: 'as-of',
  exporters: ['csv'],

  async run(tx: TenantClient, params) {
    const to = params.to ?? todayInIst();
    const from = financialYearOf(to).startsOn;
    const register = await loadRegister(tx, params.companyId);

    const groups = new Map<string, Array<{ asset: RegisteredAsset; row: Movement }>>();
    for (const asset of register) {
      const row = movement(asset, from, to);
      if (!row) continue;
      groups.set(asset.category.name, [...(groups.get(asset.category.name) ?? []), { asset, row }]);
    }

    const rows: Array<Record<string, unknown>> = [];
    const everything: Movement[] = [];
    for (const [name, members] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      rows.push({ name, kind: 'heading', net: null, ...Object.fromEntries(KEYS.map((k) => [k, null])) });
      for (const { asset, row } of members) {
        rows.push({ name: `${asset.code} · ${asset.name}`, kind: 'line', ...cells(row) });
        everything.push(row);
      }
      rows.push({ name: `Total ${name.toLowerCase()}`, kind: 'subtotal', ...cells(total(members.map((m) => m.row))) });
    }
    if (rows.length > 0) rows.push({ name: 'Total', kind: 'total', ...cells(total(everything)) });

    return {
      columns: [
        { key: 'name', header: 'Asset' },
        { key: 'openingCost', header: 'Cost at start', numeric: true, width: '15ch' },
        { key: 'additions', header: 'Added', numeric: true, width: '15ch' },
        { key: 'disposals', header: 'Sold', numeric: true, width: '15ch' },
        { key: 'closingCost', header: 'Cost now', numeric: true, width: '15ch' },
        { key: 'openingWritten', header: 'Written off at start', numeric: true, width: '15ch' },
        { key: 'charge', header: 'This year', numeric: true, width: '15ch' },
        { key: 'writtenBack', header: 'On sales', numeric: true, width: '15ch' },
        { key: 'closingWritten', header: 'Written off now', numeric: true, width: '15ch' },
        { key: 'net', header: 'Book value', numeric: true, width: '15ch' },
      ],
      rows,
      warnings: await disagreement(tx, params.companyId, to, total(everything)),
    };
  },
};

/**
 * The register and the ledger are written together, so they agree — unless a
 * bill was booked to an asset account and nobody added the asset. That is worth
 * saying, because until someone does, it is never depreciated.
 */
async function disagreement(
  tx: TenantClient,
  companyId: string,
  to: IsoDate,
  sum: Movement,
): Promise<string[]> {
  const [ledger] = await tx.$queryRaw<Array<{ balance: string }>>`
    SELECT COALESCE(SUM(j.debit - j.credit), 0)::TEXT AS balance
      FROM ledger.journal_lines j
      JOIN masters.ledger_accounts a ON a.id = j.account_id
     WHERE a.company_id = ${companyId}::uuid
       AND a.code = ANY(${FIXED_ASSET_CODES})
       AND j.voucher_date <= ${new Date(to)}`;
  const difference = Money.of(ledger?.balance ?? '0').minus(sum.closingCost.minus(sum.closingWritten));
  if (difference.isZero()) return [];
  return [
    `Your books show ₹${difference.abs().toDecimal().toFixed(2)} ${difference.isPositive() ? 'more' : 'less'} ` +
      'in fixed assets than this list. The usual reason is a bill booked to a fixed asset account ' +
      'that has not been added under Fixed assets yet.',
  ];
}

export const taxDepreciationReport: ReportDefinition = {
  id: 'tax-depreciation',
  module: 'assets',
  title: 'Depreciation for income tax',
  description: 'The whole financial year, block by block, under section 33 of the Income-tax Act, 2025.',
  group: 'Statutory',
  permission: 'report:read',
  period: 'as-of',
  exporters: ['csv'],

  async run(tx: TenantClient, params) {
    const to = params.to ?? todayInIst();
    const register = await loadRegister(tx, params.companyId);
    const year = taxYear(register, financialYearOf(to).startYear);

    const waiting = register.filter((a) => a.category.tax && !a.putToUseOn && !a.disposal).length;
    const warnings = year.blocks.flatMap((block) => {
      const gain = Money.of(block.capitalGain);
      if (gain.isZero()) return [];
      return [
        `${block.label}: sales leave a short-term capital ${gain.isPositive() ? 'gain' : 'loss'} of ` +
          `₹${gain.abs().toDecimal().toFixed(2)}. Report it under capital gains, not here.`,
      ];
    });
    if (waiting > 0) {
      warnings.push(`${waiting} asset${waiting === 1 ? ' is' : 's are'} not in use yet, so left out.`);
    }

    const columns = [
      'opening', 'additionsFullRate', 'additionsHalfRate', 'deductions',
      'depreciation', 'additionalDepreciation', 'closing',
    ] as const;
    const rows: Array<Record<string, unknown>> = year.blocks.map((b) => ({ name: b.label, kind: 'line', ...b }));
    if (rows.length > 0) {
      rows.push({
        name: `Total, ${year.label}`,
        kind: 'total',
        ...Object.fromEntries(
          columns.map((key) => [key, Money.sum(year.blocks.map((b) => Money.of(b[key]))).toString()]),
        ),
      });
    }

    return {
      columns: [
        { key: 'name', header: 'Block' },
        { key: 'opening', header: 'Value on 1 April', numeric: true, width: '16ch' },
        { key: 'additionsFullRate', header: 'Added, 180 days or more', numeric: true, width: '16ch' },
        { key: 'additionsHalfRate', header: 'Added, under 180 days', numeric: true, width: '16ch' },
        { key: 'deductions', header: 'Sale money', numeric: true, width: '16ch' },
        { key: 'depreciation', header: 'Depreciation', numeric: true, width: '16ch' },
        { key: 'additionalDepreciation', header: 'Extra 20%', numeric: true, width: '16ch' },
        { key: 'closing', header: 'Value on 31 March', numeric: true, width: '16ch' },
      ],
      rows,
      warnings,
    };
  },
};
