import { useQuery } from '@tanstack/react-query';
import { financialYearOf, todayInIst } from '@vahi/contracts';
import { allWidgets } from '../../app/registry.ts';
import { useKeys, useSession } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import styles from './Dashboard.module.css';

interface InvoiceRow {
  id: string;
  grandTotal: string;
  taxTotal: string;
  status: string;
  voucherDate: string;
}

/**
 * The dashboard.
 *
 * The KPI strip is computed from what the API already returns rather than from
 * a dedicated endpoint, which keeps the figures honestly derived from the same
 * documents the Invoices page lists — two screens disagreeing about this
 * month's sales is the fastest way to lose an accountant's trust.
 *
 * A real deployment moves this to a read model (Architecture §7.1) once the
 * document count makes summing on the client absurd. It is not absurd yet, and
 * building the read model first would be building it blind.
 */
export function Dashboard() {
  const keys = useKeys();
  const { context, company } = useSession();
  const fy = financialYearOf(todayInIst());

  const { data, isPending } = useQuery({
    queryKey: keys.dashboard(),
    queryFn: () => api.get<{ items: InvoiceRow[] }>('/invoices'),
  });

  const posted = (data?.items ?? []).filter((i) => i.status === 'posted');
  const totals = summarise(posted);
  const widgets = allWidgets();

  return (
    <Surface role="page">
      <PageHeader
        title={greeting(context?.user.fullName)}
        subtitle={`${company?.tradeName ?? company?.legalName ?? 'No company selected'} · ${fy.label}`}
      />

      <Surface role="glance">
        <Kpi label="Sales this year" value={totals.sales} loading={isPending} />
        <Kpi label="Tax collected" value={totals.tax} loading={isPending} />
        <Kpi label="Documents posted" value={String(posted.length)} plain loading={isPending} />
        <Kpi label="Average invoice" value={totals.average} loading={isPending} />
      </Surface>

      {widgets.length > 0 && (
        <div className={styles.widgets}>
          {widgets.map((widget) => (
            <div key={widget.id} data-size={widget.size}>
              <widget.component />
            </div>
          ))}
        </div>
      )}

      <Surface role="insight" className={styles.insight}>
        <div>
          <h2 className={styles.insightTitle}>Everything is posted through one engine</h2>
          <p className={styles.insightBody}>
            Each figure above comes from the same journal lines your returns will
            be built from. There is no separate reporting store to reconcile,
            because there is no separate store.
          </p>
        </div>
      </Surface>
    </Surface>
  );
}

function Kpi({
  label,
  value,
  plain,
  loading,
}: {
  readonly label: string;
  readonly value: string;
  readonly plain?: boolean;
  readonly loading?: boolean;
}) {
  return (
    <Surface role="kpi">
      <span className={styles.kpiLabel}>{label}</span>
      <span className={styles.kpiValue}>
        {loading ? (
          <span className={styles.kpiSkeleton} aria-hidden="true" />
        ) : plain ? (
          <span data-numeric>{value}</span>
        ) : (
          <Money value={value} size="display" />
        )}
      </span>
    </Surface>
  );
}

/**
 * Sums as decimal strings. Never `reduce((a, b) => a + Number(b.total))` — a
 * float sum of four hundred invoices is wrong by paise, and paise are what an
 * accountant checks first.
 */
function summarise(rows: readonly InvoiceRow[]) {
  const add = (a: string, b: string) => {
    const scale = 10_000n;
    const toMinor = (v: string) => {
      const [whole = '0', frac = ''] = v.replace('-', '').split('.');
      const padded = frac.padEnd(4, '0').slice(0, 4);
      const magnitude = BigInt(whole) * scale + BigInt(padded || '0');
      return v.trimStart().startsWith('-') ? -magnitude : magnitude;
    };
    const sum = toMinor(a) + toMinor(b);
    const negative = sum < 0n;
    const abs = negative ? -sum : sum;
    return `${negative ? '-' : ''}${abs / scale}.${String(abs % scale).padStart(4, '0')}`;
  };

  const sales = rows.reduce((acc, row) => add(acc, row.grandTotal), '0.0000');
  const tax = rows.reduce((acc, row) => add(acc, row.taxTotal), '0.0000');

  const average =
    rows.length === 0
      ? '0.0000'
      : (() => {
          const [whole = '0', frac = '0000'] = sales.split('.');
          const minor = BigInt(whole) * 10_000n + BigInt(frac.padEnd(4, '0').slice(0, 4));
          const per = minor / BigInt(rows.length);
          return `${per / 10_000n}.${String(per % 10_000n).padStart(4, '0')}`;
        })();

  return { sales, tax, average };
}

function greeting(name: string | undefined): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(new Date()),
  );

  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = name?.split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}
