import { Money } from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import type {
  ReportDefinition,
  ReportParams,
  ReportResult,
} from '../../../kernel/registry/report.registry.js';
import { accountBalances, groupBy, withActivity } from './balances.js';

/**
 * The profit and loss account.
 *
 * What a business owner actually reads. The trial balance proves the ledger is
 * sound; this says whether the year is going well, and those are different
 * questions.
 *
 * Grouped by Schedule III head, which the chart of accounts has carried since
 * provisioning — so the statutory shape falls out of the data rather than being
 * imposed by a mapping table someone has to maintain.
 */
export const profitAndLossReport: ReportDefinition = {
  id: 'profit-and-loss',
  module: 'reporting',
  title: 'Profit and loss',
  description: 'Income less expenses for a period, grouped by Schedule III head.',
  group: 'Financial',
  permission: 'report:read',
  period: 'range',
  exporters: ['csv', 'xlsx'],

  async run(tx: TenantClient, params: ReportParams): Promise<ReportResult> {
    const to = params.to ?? new Date().toISOString().slice(0, 10);
    // Defaults to the financial year containing `to`, because that is the
    // period anyone asking for a P&L means unless they say otherwise.
    const from = params.from ?? financialYearStart(to);

    const rows = withActivity(await accountBalances(tx, params.companyId, { from, to }));

    const income = rows.filter((r) => r.nature === 'income');
    const expenses = rows.filter((r) => r.nature === 'expense');

    const totalIncome = Money.sum(income.map((r) => r.balance));
    const totalExpenses = Money.sum(expenses.map((r) => r.balance));
    const profit = totalIncome.minus(totalExpenses);

    /**
     * Income first, then expenses, with a subtotal after each group. Presented
     * as one column of figures rather than two facing columns: the T-account
     * layout is traditional and is harder to read on a screen, and the sign is
     * what carries the meaning.
     */
    const presented: Array<Record<string, unknown>> = [];

    presented.push({ label: 'Income', amount: null, kind: 'heading' });
    for (const group of groupBy(income, (r) => r.schedule3Head ?? r.group)) {
      for (const row of group.rows) {
        presented.push({ label: `${row.code} · ${row.name}`, amount: row.balance.toString(), kind: 'line' });
      }
      presented.push({ label: group.group, amount: group.total.toString(), kind: 'subtotal' });
    }
    presented.push({ label: 'Total income', amount: totalIncome.toString(), kind: 'total' });

    presented.push({ label: 'Expenses', amount: null, kind: 'heading' });
    for (const group of groupBy(expenses, (r) => r.schedule3Head ?? r.group)) {
      for (const row of group.rows) {
        presented.push({ label: `${row.code} · ${row.name}`, amount: row.balance.toString(), kind: 'line' });
      }
      presented.push({ label: group.group, amount: group.total.toString(), kind: 'subtotal' });
    }
    presented.push({ label: 'Total expenses', amount: totalExpenses.toString(), kind: 'total' });

    presented.push({
      label: profit.isNegative() ? 'Loss for the period' : 'Profit for the period',
      amount: profit.toString(),
      kind: 'result',
    });

    return {
      columns: [
        { key: 'label', header: 'Account' },
        { key: 'amount', header: 'Amount', numeric: true, width: '18ch' },
      ],
      rows: presented,
      summary: {
        from,
        to,
        totalIncome: totalIncome.toString(),
        totalExpenses: totalExpenses.toString(),
        profit: profit.toString(),
        isLoss: profit.isNegative(),
        // A margin is what the owner is actually looking for, and computing it
        // here means the browser never divides money.
        marginPercent: totalIncome.isZero()
          ? null
          : profit.times(100).dividedBy(totalIncome.toDecimal()).round(2).toString(),
      },
      warnings: rows.length === 0 ? ['Nothing has been posted in this period.'] : [],
    };
  },
};

/** 1 April of the financial year containing the date. */
function financialYearStart(date: string): string {
  const [year, month] = date.split('-').map(Number);
  const startYear = (month ?? 1) >= 4 ? year! : year! - 1;
  return `${startYear}-04-01`;
}
