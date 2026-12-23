import { addDays, Money } from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import type {
  ReportDefinition,
  ReportParams,
  ReportResult,
} from '../../../kernel/registry/report.registry.js';
import { accountBalances, groupBy, periodResult, withActivity } from './balances.js';

/**
 * The balance sheet.
 *
 * The subtlety worth stating, because it is the thing most often got wrong:
 * **a balance sheet does not balance without the current period's profit.**
 *
 * Assets equal liabilities plus equity only once the year's result is included
 * in equity — profit is money the business owes its owners. So this computes the
 * result and presents it inside equity, rather than showing a difference at the
 * bottom and calling it a rounding issue.
 *
 * Earlier years count too. Until a year is closed its income and expenses stay
 * in their own accounts, so its profit is brought forward here. Closing the year
 * moves the same amount into Retained Earnings, and this line becomes nil by
 * itself: either way it is counted once.
 */
export const balanceSheetReport: ReportDefinition = {
  id: 'balance-sheet',
  module: 'reporting',
  title: 'Balance sheet',
  description: 'What the business owns and owes, at a date, in Schedule III shape.',
  group: 'Financial',
  permission: 'report:read',
  period: 'as-of',
  exporters: ['csv', 'xlsx'],

  async run(tx: TenantClient, params: ReportParams): Promise<ReportResult> {
    const asOf = params.to ?? new Date().toISOString().slice(0, 10);

    // Cumulative from the day the books opened: an asset does not reset in April.
    const rows = withActivity(await accountBalances(tx, params.companyId, { to: asOf }));

    // The current year's result, which has not yet been closed into equity.
    const yearStart = financialYearStart(asOf);
    const { profit } = await periodResult(tx, params.companyId, { from: yearStart, to: asOf });
    const { profit: broughtForward } = await periodResult(tx, params.companyId, {
      to: addDays(yearStart, -1),
    });

    const assets = rows.filter((r) => r.nature === 'asset');
    const liabilities = rows.filter((r) => r.nature === 'liability');
    const equity = rows.filter((r) => r.nature === 'equity');

    const totalAssets = Money.sum(assets.map((r) => r.balance));
    const totalLiabilities = Money.sum(liabilities.map((r) => r.balance));
    const totalEquity = Money.sum(equity.map((r) => r.balance))
      .plus(broughtForward)
      .plus(profit);

    const presented: Array<Record<string, unknown>> = [];

    const section = (label: string, entries: typeof assets, total: Money) => {
      presented.push({ label, amount: null, kind: 'heading' });
      for (const group of groupBy(entries, (r) => r.schedule3Head ?? r.group)) {
        for (const row of group.rows) {
          presented.push({
            label: `${row.code} · ${row.name}`,
            amount: row.balance.toString(),
            kind: 'line',
          });
        }
        presented.push({ label: group.group, amount: group.total.toString(), kind: 'subtotal' });
      }
      presented.push({ label: `Total ${label.toLowerCase()}`, amount: total.toString(), kind: 'total' });
    };

    section('Assets', assets, totalAssets);
    section('Liabilities', liabilities, totalLiabilities);

    // Equity, with the year's result shown as its own line rather than folded
    // into a total — an owner wants to see it, and hiding it would make the
    // section look like it balances by coincidence.
    presented.push({ label: 'Equity', amount: null, kind: 'heading' });
    for (const row of equity) {
      presented.push({ label: `${row.code} · ${row.name}`, amount: row.balance.toString(), kind: 'line' });
    }
    if (!broughtForward.isZero()) {
      presented.push({
        label: `${broughtForward.isNegative() ? 'Loss' : 'Profit'} brought forward from earlier years`,
        amount: broughtForward.toString(),
        kind: 'line',
      });
    }
    presented.push({
      label: profit.isNegative() ? 'Loss for the current period' : 'Profit for the current period',
      amount: profit.toString(),
      kind: 'line',
    });
    presented.push({ label: 'Total equity', amount: totalEquity.toString(), kind: 'total' });

    const difference = totalAssets.minus(totalLiabilities.plus(totalEquity));

    const warnings: string[] = [];
    if (!difference.isZero()) {
      warnings.push(
        `Assets exceed liabilities and equity by ${difference.toString()}. This should be ` +
          `impossible: the database rejects an unbalanced voucher at commit, so a ` +
          `difference here means either a constraint was bypassed or an account is ` +
          `grouped under the wrong nature. Check the chart of accounts before filing.`,
      );
    }

    return {
      columns: [
        { key: 'label', header: 'Account' },
        { key: 'amount', header: 'Amount', numeric: true, width: '18ch' },
      ],
      rows: presented,
      summary: {
        asOf,
        totalAssets: totalAssets.toString(),
        totalLiabilities: totalLiabilities.toString(),
        totalEquity: totalEquity.toString(),
        currentPeriodProfit: profit.toString(),
        difference: difference.toString(),
        balanced: difference.isZero(),
      },
      warnings,
    };
  },
};

function financialYearStart(date: string): string {
  const [year, month] = date.split('-').map(Number);
  const startYear = (month ?? 1) >= 4 ? year! : year! - 1;
  return `${startYear}-04-01`;
}
