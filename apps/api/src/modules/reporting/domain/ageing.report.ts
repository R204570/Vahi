import { Money } from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import type {
  ReportDefinition,
  ReportParams,
  ReportResult,
} from '../../../kernel/registry/report.registry.js';

/**
 * Receivables ageing.
 *
 * The report a business acts on rather than files. A trial balance says the
 * books are sound; this says who to telephone this afternoon.
 *
 * Buckets are measured from the **due date**, not the invoice date. An invoice
 * on 60-day terms raised ninety days ago is thirty days late, not ninety — and
 * a report that says ninety produces an argument with a customer who is right.
 */
const BUCKETS = [
  { key: 'current', label: 'Not yet due', from: Number.NEGATIVE_INFINITY, to: 0 },
  { key: 'd1_30', label: '1–30 days', from: 1, to: 30 },
  { key: 'd31_60', label: '31–60 days', from: 31, to: 60 },
  { key: 'd61_90', label: '61–90 days', from: 61, to: 90 },
  { key: 'd90_plus', label: 'Over 90 days', from: 91, to: Number.POSITIVE_INFINITY },
] as const;

export const receivablesAgeingReport: ReportDefinition = {
  id: 'receivables-ageing',
  module: 'reporting',
  title: 'Receivables ageing',
  description: 'Who owes what, and for how long past due.',
  group: 'Operational',
  permission: 'report:read',
  period: 'as-of',
  exporters: ['csv', 'xlsx'],

  async run(tx: TenantClient, params: ReportParams): Promise<ReportResult> {
    const asOf = params.to ?? new Date().toISOString().slice(0, 10);

    /**
     * Outstanding is the document total less everything allocated against it —
     * the same definition the receipt screen uses, so the two cannot disagree
     * about whether an invoice is paid.
     */
    const rows = await tx.$queryRaw<
      Array<{
        party_id: string;
        party_name: string;
        outstanding: string;
        overdue_days: number;
      }>
    >`
      SELECT p.id                                        AS party_id,
             p.name                                      AS party_name,
             (v.grand_total - COALESCE(SUM(a.amount), 0))::TEXT AS outstanding,
             (${new Date(asOf)}::date - COALESCE(v.due_date, v.voucher_date))::INT AS overdue_days
        FROM ledger.vouchers v
        JOIN masters.parties p ON p.id = v.party_id
        LEFT JOIN ledger.allocations a ON a.settled_id = v.id
       WHERE v.company_id = ${params.companyId}::uuid
         AND v.status     = 'posted'
         AND v.voucher_date <= ${new Date(asOf)}
         AND v.kind IN ('sales_invoice', 'export_invoice', 'bill_of_supply')
       GROUP BY p.id, p.name, v.id, v.grand_total, v.due_date, v.voucher_date
      HAVING v.grand_total > COALESCE(SUM(a.amount), 0)`;

    // One row per party, with each document dropped into its bucket.
    const byParty = new Map<string, { name: string; buckets: Map<string, Money>; total: Money }>();

    for (const row of rows) {
      const outstanding = Money.of(row.outstanding);
      const bucket =
        BUCKETS.find((b) => row.overdue_days >= b.from && row.overdue_days <= b.to) ?? BUCKETS[0];

      const party = byParty.get(row.party_id) ?? {
        name: row.party_name,
        buckets: new Map<string, Money>(),
        total: Money.zero(),
      };

      party.buckets.set(
        bucket.key,
        (party.buckets.get(bucket.key) ?? Money.zero()).plus(outstanding),
      );
      party.total = party.total.plus(outstanding);
      byParty.set(row.party_id, party);
    }

    // Largest debtor first: the list is worked from the top, and the biggest
    // exposure is what a collections call should start with.
    const presented = [...byParty.values()]
      .sort((a, b) => (b.total.greaterThan(a.total) ? 1 : -1))
      .map((party) => ({
        party: party.name,
        ...Object.fromEntries(
          BUCKETS.map((b) => [b.key, (party.buckets.get(b.key) ?? Money.zero()).toString()]),
        ),
        total: party.total.toString(),
      }));

    const bucketTotals = Object.fromEntries(
      BUCKETS.map((b) => [
        b.key,
        Money.sum(
          [...byParty.values()].map((p) => p.buckets.get(b.key) ?? Money.zero()),
        ).toString(),
      ]),
    );

    const grandTotal = Money.sum([...byParty.values()].map((p) => p.total));
    const overdue = Money.sum(
      BUCKETS.filter((b) => b.key !== 'current').map((b) => Money.of(bucketTotals[b.key] ?? '0')),
    );

    return {
      columns: [
        { key: 'party', header: 'Customer' },
        ...BUCKETS.map((b) => ({
          key: b.key,
          header: b.label,
          numeric: true,
          width: '14ch',
        })),
        { key: 'total', header: 'Total', numeric: true, width: '16ch' },
      ],
      rows: presented,
      summary: {
        asOf,
        customers: presented.length,
        ...bucketTotals,
        totalOutstanding: grandTotal.toString(),
        totalOverdue: overdue.toString(),
        // The figure that matters: what proportion is late.
        overduePercent: grandTotal.isZero()
          ? '0.00'
          : overdue.times(100).dividedBy(grandTotal.toDecimal()).round(2).toString(),
      },
      warnings: [],
    };
  },
};
