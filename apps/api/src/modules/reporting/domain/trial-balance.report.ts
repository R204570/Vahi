import { Money } from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import type {
  ReportDefinition,
  ReportParams,
  ReportResult,
} from '../../../kernel/registry/report.registry.js';

/**
 * The trial balance.
 *
 * This is the report the whole build is answerable to: PRD §5.1 makes "a CA can
 * audit a month of entries and the trial balance ties" the exit criterion for
 * R1. Every constraint in the ledger — the deferred balance trigger, the
 * revoked UPDATE on journal lines, the gapless numbering — exists so that this
 * report comes out even, and until something computes it, none of that is
 * demonstrated to anyone who does not read SQL.
 *
 * It sums debits and credits per account and reports whether they agree. If
 * they ever do not, that is not a reporting bug: it means a constraint has been
 * bypassed, and the report says so in those terms rather than quietly showing a
 * difference at the bottom.
 */
export const trialBalanceReport: ReportDefinition = {
  id: 'trial-balance',
  module: 'reporting',
  title: 'Trial balance',
  description:
    'Every account with a movement, its debit and credit totals, and whether the two agree.',
  group: 'Financial',
  permission: 'report:read',
  period: 'as-of',
  exporters: ['csv', 'xlsx'],

  async run(tx: TenantClient, params: ReportParams): Promise<ReportResult> {
    const asOf = params.to ?? params.from ?? new Date().toISOString().slice(0, 10);

    /**
     * Raw SQL, deliberately. This is an aggregate across every posting in the
     * company joined to the chart of accounts, and expressing it through the
     * ORM would produce several round trips and a shape that has to be
     * reassembled in JavaScript. technical_req §2 says reporting SQL stays SQL.
     *
     * Row-level security still applies — the query runs as the application
     * role inside the tenant-scoped transaction, so `company_id` is enforced
     * beneath this WHERE clause rather than by it.
     */
    const rows = await tx.$queryRaw<
      Array<{
        account_id: string;
        code: string;
        name: string;
        nature: string;
        group_name: string;
        opening_balance: string;
        opening_dr_cr: string | null;
        debit: string;
        credit: string;
      }>
    >`
      SELECT a.id                          AS account_id,
             a.code,
             a.name,
             g.nature,
             g.name                        AS group_name,
             a.opening_balance::TEXT       AS opening_balance,
             a.opening_dr_cr,
             COALESCE(SUM(j.debit), 0)::TEXT  AS debit,
             COALESCE(SUM(j.credit), 0)::TEXT AS credit
        FROM masters.ledger_accounts a
        JOIN masters.account_groups g ON g.id = a.group_id
        LEFT JOIN ledger.journal_lines j
               ON j.account_id = a.id
              AND j.voucher_date <= ${new Date(asOf)}
       WHERE a.company_id = ${params.companyId}::uuid
       GROUP BY a.id, a.code, a.name, g.nature, g.name, a.opening_balance, a.opening_dr_cr
      HAVING COALESCE(SUM(j.debit), 0) <> 0
          OR COALESCE(SUM(j.credit), 0) <> 0
          OR a.opening_balance <> 0
       ORDER BY a.code`;

    let totalDebit = Money.zero();
    let totalCredit = Money.zero();

    const result = rows.map((row) => {
      const opening = Money.of(row.opening_balance);
      const openingDebit = row.opening_dr_cr === 'DR' ? opening : Money.zero();
      const openingCredit = row.opening_dr_cr === 'CR' ? opening : Money.zero();

      const debit = Money.of(row.debit).plus(openingDebit);
      const credit = Money.of(row.credit).plus(openingCredit);

      totalDebit = totalDebit.plus(debit);
      totalCredit = totalCredit.plus(credit);

      /**
       * An account is shown on the side it actually sits on, not on both.
       * A trial balance with a figure in each column for the same account is
       * how a reader loses confidence in the whole page.
       */
      const net = debit.minus(credit);
      const onDebitSide = net.isPositive();

      return {
        code: row.code,
        name: row.name,
        group: row.group_name,
        nature: row.nature,
        debit: onDebitSide ? net.toString() : '0.0000',
        credit: onDebitSide ? '0.0000' : net.negated().toString(),
      };
    });

    // Re-total from the presented columns, so the figures under the table are
    // the ones above it rather than a parallel calculation that could differ.
    const presentedDebit = Money.sum(result.map((r) => Money.of(r.debit)));
    const presentedCredit = Money.sum(result.map((r) => Money.of(r.credit)));
    const difference = presentedDebit.minus(presentedCredit);

    const warnings: string[] = [];
    if (!difference.isZero()) {
      warnings.push(
        `The trial balance is out by ${difference.abs().toString()}. This should be ` +
          `impossible — the database rejects an unbalanced voucher at commit — so it ` +
          `indicates a constraint has been bypassed. Do not file from these figures; ` +
          `raise it as an incident.`,
      );
    }

    return {
      columns: [
        { key: 'code', header: 'Code', width: '10ch' },
        { key: 'name', header: 'Account' },
        { key: 'group', header: 'Group', width: '22ch' },
        { key: 'debit', header: 'Debit', numeric: true, width: '16ch' },
        { key: 'credit', header: 'Credit', numeric: true, width: '16ch' },
      ],
      rows: result,
      summary: {
        asOf,
        accounts: result.length,
        totalDebit: presentedDebit.toString(),
        totalCredit: presentedCredit.toString(),
        difference: difference.toString(),
        balanced: difference.isZero(),
        // Kept because the two should be identical; if they ever are not, the
        // per-account netting above is what went wrong, not the ledger.
        grossDebit: totalDebit.toString(),
        grossCredit: totalCredit.toString(),
      },
      warnings,
    };
  },
};
