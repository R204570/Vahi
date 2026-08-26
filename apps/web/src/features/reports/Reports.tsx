import { useQuery } from '@tanstack/react-query';
import { financialYearOf, todayInIst } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';
import styles from './Reports.module.css';

interface ReportIndex {
  groups: Array<{
    group: string;
    reports: Array<{
      id: string;
      title: string;
      description: string;
      period: 'as-of' | 'range' | 'financial-year';
      exporters: string[];
    }>;
  }>;
}

interface ReportRun {
  id: string;
  title: string;
  columns: Array<{ key: string; header: string; numeric?: boolean; width?: string }>;
  rows: Array<Record<string, unknown>>;
  summary?: Record<string, unknown>;
  warnings?: string[];
}

/**
 * Reports.
 *
 * The tabs are read from the server's registry rather than listed here, so a
 * report added in a backend module appears without this file changing — and one
 * the user lacks permission for never appears as a tab they are then refused
 * from.
 */
export function Reports() {
  const keys = useKeys();
  const [active, setActive] = useState('trial-balance');
  const [asOf, setAsOf] = useState(todayInIst());
  // 1 April of the financial year containing today — the period anyone asking
  // for a profit and loss account means unless they say otherwise.
  const [from, setFrom] = useState(() => `${financialYearOf(todayInIst()).startYear}-04-01`);

  const { data: index } = useQuery({
    queryKey: [...keys.scope, 'reports'],
    queryFn: () => api.get<ReportIndex>('/reports'),
  });

  const all = index?.groups.flatMap((g) => g.reports) ?? [];
  const current = all.find((r) => r.id === active);
  // A report declares the period it measures; the controls follow from that
  // rather than from a list kept in step by hand.
  const needsRange = current?.period === 'range';

  const { data: report, isPending } = useQuery({
    queryKey: [...keys.scope, 'report', active, asOf, needsRange ? from : null],
    queryFn: () =>
      api.get<ReportRun>(`/reports/${active}`, needsRange ? { from, to: asOf } : { to: asOf }),
    enabled: Boolean(active),
  });

  const columns: readonly Column<Record<string, unknown>>[] =
    report?.columns.map((c) => ({
      key: c.key,
      header: c.header,
      numeric: c.numeric,
      width: c.width,
      render: (row) => {
        if (!c.numeric) {
          const kind = row.kind as string | undefined;
          const label = String(row[c.key] ?? '');
          // Headings, subtotals and the result are structure, not data — a
          // statement that renders them as ordinary rows is a list of numbers.
          return kind && kind !== 'line' ? (
            <span data-row-kind={kind}>{label}</span>
          ) : (
            label
          );
        }
        const value = String(row[c.key] ?? '0');
        // A zero in a trial balance column means "not on this side", and a
        // column of 0.00 against every row is noise that hides the figures
        // that are there.
        if (row[c.key] === null) return null;
        return Number(value) === 0 ? (
          <span data-muted>—</span>
        ) : (
          <span data-row-kind={(row.kind as string) ?? undefined}>
            <Money value={value} showCurrency={false} />
          </span>
        );
      },
    })) ?? [];

  const summary = report?.summary as
    | { totalDebit: string; totalCredit: string; difference: string; balanced: boolean }
    | undefined;

  return (
    <Surface role="page">
      <PageHeader
        title="Reports"
        subtitle={current?.description}
        actions={
          current?.exporters.includes('csv') ? (
            <a
              href={`/api/v1/reports/${active}/export.csv?to=${asOf}${needsRange ? `&from=${from}` : ''}`}
              download
            >
              <Button icon={<Icons.download size={14} />}>Export CSV</Button>
            </a>
          ) : undefined
        }
      />

      <div className={styles.layout}>
        <nav className={styles.index} aria-label="Reports">
          {index?.groups.map((group) => (
            <section key={group.group}>
              <h2 className={styles.groupName}>{group.group}</h2>
              <ul>
                {group.reports.map((r) => (
                  <li key={r.id}>
                    <button
                      onClick={() => setActive(r.id)}
                      data-active={r.id === active || undefined}
                      aria-current={r.id === active ? 'page' : undefined}
                    >
                      {r.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>

        <div className={styles.main}>
          <Surface role="table-card">
            <Surface role="toolbar">
              {needsRange && (
                <label className={styles.dateLabel}>
                  From
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    className={styles.date}
                  />
                </label>
              )}
              <label className={styles.dateLabel}>
                {needsRange ? 'To' : 'As at'}
                <input
                  type="date"
                  value={asOf}
                  onChange={(e) => setAsOf(e.target.value)}
                  className={styles.date}
                />
              </label>
            </Surface>

            {/* A trial balance that does not tie is not a display problem: the
                database rejects an unbalanced voucher at commit, so a
                difference means a constraint was bypassed. It is said in those
                terms rather than shown as a number at the bottom. */}
            {report?.warnings?.map((warning) => (
              <div key={warning} className={styles.warning} role="alert">
                <Icons.warning size={14} />
                <span>{warning}</span>
              </div>
            ))}

            <Table
              caption={report?.title ?? 'Report'}
              columns={columns}
              rows={report?.rows ?? []}
              rowKey={(row) => String(row.code ?? row.name ?? '')}
              loading={isPending}
              empty={
                <>
                  <h2>Nothing to report yet</h2>
                  <p>
                    Post a document and it will appear here. The trial balance is
                    built from the ledger itself, not from a separate store.
                  </p>
                </>
              }
            />

            {summary && report && report.rows.length > 0 && (
              <div className={styles.totals} data-balanced={summary.balanced || undefined}>
                <span className={styles.totalsLabel}>
                  {summary.balanced ? (
                    <>
                      <Icons.check size={13} /> Debits equal credits
                    </>
                  ) : (
                    <>
                      <Icons.warning size={13} /> Out by {summary.difference}
                    </>
                  )}
                </span>
                <span className={styles.totalsFigures}>
                  <Money value={summary.totalDebit} showCurrency={false} />
                  <Money value={summary.totalCredit} showCurrency={false} />
                </span>
              </div>
            )}
          </Surface>
        </div>
      </div>
    </Surface>
  );
}
