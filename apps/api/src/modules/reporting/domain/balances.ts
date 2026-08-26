import { Money } from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';

/**
 * Account balances, as of a date — the one query every financial report is
 * built on.
 *
 * Shared rather than repeated so the trial balance, the profit and loss account
 * and the balance sheet cannot disagree about what an account is worth. Three
 * reports with three slightly different sums is how a business ends up unable
 * to say which figure is the real one.
 */

export interface AccountBalanceRow {
  readonly accountId: string;
  readonly code: string;
  readonly name: string;
  readonly nature: 'asset' | 'liability' | 'income' | 'expense' | 'equity';
  readonly group: string;
  readonly schedule3Head: string | null;
  /** Signed by the account's normal balance: positive means "as expected". */
  readonly balance: Money;
  readonly debit: Money;
  readonly credit: Money;
}

export async function accountBalances(
  tx: TenantClient,
  companyId: string,
  options: { from?: string; to: string },
): Promise<AccountBalanceRow[]> {
  /**
   * Raw SQL, deliberately: this is an aggregate over every posting joined to
   * the chart of accounts, and technical_req §2 keeps reporting SQL as SQL.
   * Row-level security still applies — the query runs as the application role
   * inside the tenant-scoped transaction, so company_id is enforced beneath
   * this WHERE clause rather than by it.
   *
   * `from` is used by the profit and loss account, which measures a period.
   * The balance sheet omits it, because a balance is cumulative from the day
   * the books opened — an asset does not reset in April.
   */
  const rows = await tx.$queryRaw<
    Array<{
      account_id: string;
      code: string;
      name: string;
      nature: string;
      group_name: string;
      schedule3_head: string | null;
      opening_balance: string;
      opening_dr_cr: string | null;
      debit: string;
      credit: string;
    }>
  >`
    SELECT a.id                            AS account_id,
           a.code,
           a.name,
           g.nature,
           g.name                          AS group_name,
           g.schedule3_head,
           a.opening_balance::TEXT         AS opening_balance,
           a.opening_dr_cr,
           COALESCE(SUM(j.debit), 0)::TEXT  AS debit,
           COALESCE(SUM(j.credit), 0)::TEXT AS credit
      FROM masters.ledger_accounts a
      JOIN masters.account_groups g ON g.id = a.group_id
      LEFT JOIN ledger.journal_lines j
             ON j.account_id = a.id
            AND j.voucher_date <= ${new Date(options.to)}
            AND (${options.from ?? null}::date IS NULL OR j.voucher_date >= ${options.from ?? null}::date)
     WHERE a.company_id = ${companyId}::uuid
     GROUP BY a.id, a.code, a.name, g.nature, g.name, g.schedule3_head,
              a.opening_balance, a.opening_dr_cr
     ORDER BY a.code`;

  return rows.map((row) => {
    const opening = Money.of(row.opening_balance);
    // An opening balance is a period figure only for balance-sheet accounts;
    // including it in a P&L range would carry last year's result into this one.
    const includeOpening = !options.from || row.nature === 'asset' || row.nature === 'liability' || row.nature === 'equity';

    const openingDebit = includeOpening && row.opening_dr_cr === 'DR' ? opening : Money.zero();
    const openingCredit = includeOpening && row.opening_dr_cr === 'CR' ? opening : Money.zero();

    const debit = Money.of(row.debit).plus(openingDebit);
    const credit = Money.of(row.credit).plus(openingCredit);

    const nature = row.nature as AccountBalanceRow['nature'];
    const debitPositive = nature === 'asset' || nature === 'expense';

    return {
      accountId: row.account_id,
      code: row.code,
      name: row.name,
      nature,
      group: row.group_name,
      schedule3Head: row.schedule3_head,
      balance: debitPositive ? debit.minus(credit) : credit.minus(debit),
      debit,
      credit,
    };
  });
}

/** Rows that moved, or that carry an opening figure. */
export function withActivity(rows: readonly AccountBalanceRow[]): AccountBalanceRow[] {
  return rows.filter((row) => !row.balance.isZero());
}

/** Grouped for presentation, with each group's subtotal. */
export function groupBy(
  rows: readonly AccountBalanceRow[],
  key: (row: AccountBalanceRow) => string,
): Array<{ group: string; rows: AccountBalanceRow[]; total: Money }> {
  const groups = new Map<string, AccountBalanceRow[]>();

  for (const row of rows) {
    const name = key(row);
    const existing = groups.get(name);
    if (existing) existing.push(row);
    else groups.set(name, [row]);
  }

  return [...groups.entries()].map(([group, groupRows]) => ({
    group,
    rows: groupRows,
    total: Money.sum(groupRows.map((r) => r.balance)),
  }));
}

/**
 * The result for a period: income less expenses.
 *
 * Exported because the balance sheet needs it. A balance sheet that omits the
 * current period's profit does not balance — the difference *is* the profit —
 * and presenting it with a plug figure would be worse than not presenting it.
 */
export async function periodResult(
  tx: TenantClient,
  companyId: string,
  options: { from?: string; to: string },
): Promise<{ income: Money; expenses: Money; profit: Money }> {
  const rows = await accountBalances(tx, companyId, options);

  const income = Money.sum(rows.filter((r) => r.nature === 'income').map((r) => r.balance));
  const expenses = Money.sum(rows.filter((r) => r.nature === 'expense').map((r) => r.balance));

  return { income, expenses, profit: income.minus(expenses) };
}
