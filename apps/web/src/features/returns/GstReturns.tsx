import { useMutation, useQuery } from '@tanstack/react-query';
import { Money as MoneyValue, todayInIst } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { queryClient } from '../../lib/query.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Link } from '../../ui/primitives/Link.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';
import styles from './Returns.module.css';

type Row = Record<string, string>;

interface FormTable {
  id: string;
  box: string;
  title: string;
  columns: Array<{ key: string; header: string; numeric?: boolean }>;
  rows: Row[];
}
interface Prepared {
  registrations: Array<{ id: string; gstin: string; quarterly: boolean }>;
  registration: { id: string; gstin: string; quarterly: boolean };
  period: { from: string; to: string; label: string };
  closed: { id: string; on: string } | null;
  /** Whether the period has ended. */
  over: boolean;
  problems: string[];
  gstr1: FormTable[];
  gstr3b: { tables: FormTable[]; toPay: string; creditLeft: string };
}
type Answer = Prepared | { registrations: []; registration: null };

type Form = 'gstr3b' | 'gstr1';

/** Figures that are rupees. The other numeric columns are counts and rates. */
const RUPEES = new Set(['value', 'taxable', 'igst', 'cgst', 'sgst', 'cess', 'other', 'same']);

const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** The month that is due now: the one that has just ended. */
function lastMonth(): string {
  const [year, month] = todayInIst().split('-').map(Number) as [number, number];
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}

function cell(key: string, row: Row) {
  const value = row[key];
  if (value === undefined) return '–';
  if (RUPEES.has(key)) return <Money value={value} showCurrency={false} />;
  if (key === 'date') return formatDate(value);
  if (key === 'quantity') return MoneyValue.of(value).toString().replace(/\.?0+$/, '');
  return value;
}

function columnsOf(table: FormTable): readonly Column<Row>[] {
  // Almost nobody has a reverse-charge sale; a column of N pushes the tax off screen.
  const shown = table.columns.filter(
    (column) => column.key !== 'reverse' || table.rows.some((row) => row.reverse === 'Y'),
  );
  return shown.map((column, index) => ({
    key: column.key,
    header: column.header || <span className="sr-only">Row</span>,
    ...(column.numeric ? { numeric: true } : {}),
    ...(index === 0 ? { slot: 'title' as const } : {}),
    render: (row) => cell(column.key, row),
  }));
}

/**
 * GST returns.
 *
 * The server works the forms out from posted documents each time; this lays them
 * out box by box as the portal does, so filing is copying across. Filing itself
 * still happens there.
 */
export function GstReturns() {
  const keys = useKeys();
  const [month, setMonth] = useState(lastMonth);
  const [registration, setRegistration] = useState('');
  const [form, setForm] = useState<Form>('gstr3b');

  const { data, error } = useQuery({
    queryKey: [...keys.scope, 'returns', month, registration],
    queryFn: () =>
      api.get<Answer>('/returns/gst', { month, ...(registration ? { registration } : {}) }),
    enabled: month !== '',
    placeholderData: (previous) => previous,
  });

  const header = (
    <PageHeader title="GST returns" subtitle="Worked out from your posted bills, box by box" />
  );
  if (error) {
    return <Surface role="page">{header}<p className={styles.error} role="alert">{error.message}</p></Surface>;
  }
  if (!data) return <Surface role="page">{header}</Surface>;
  if (!data.registration) {
    return (
      <Surface role="page">
        {header}
        <Surface role="panel">
          <h2 className={styles.title}>Add your GSTIN first</h2>
          <p className={styles.lead}>Returns are filed per GSTIN, and this company has none yet.</p>
          <Link to="/app/settings"><Button variant="primary">Open settings</Button></Link>
        </Surface>
      </Surface>
    );
  }

  const tables = form === 'gstr1' ? data.gstr1 : data.gstr3b.tables;
  const filled = tables.filter((table) => table.rows.length > 0);
  const empty = tables.filter((table) => table.rows.length === 0);
  const csv = (table: FormTable) =>
    `/api/v1/returns/gst/${form}/${table.id}.csv?month=${month}&registration=${data.registration.id}`;

  return (
    <Surface role="page">
      {header}
      <div className={styles.stack}>
        <div className={styles.controls}>
          <Field
            label={data.registration.quarterly ? 'Any month of the quarter' : 'Month'}
            type="month"
            max={todayInIst().slice(0, 7)}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
          {data.registrations.length > 1 && (
            <SelectField label="GSTIN" value={data.registration.id} onChange={(e) => setRegistration(e.target.value)}>
              {data.registrations.map((r) => <option key={r.id} value={r.id}>{r.gstin}</option>)}
            </SelectField>
          )}
          <div className={styles.tabs} role="group" aria-label="Form">
            {([['gstr3b', 'GSTR-3B'], ['gstr1', 'GSTR-1']] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={form === id} onClick={() => setForm(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <dl className={styles.figures}>
          <div><dt>Return for</dt><dd>{data.period.label}</dd></div>
          <div><dt>GST to pay in cash</dt><dd><Money value={data.gstr3b.toPay} /></dd></div>
          <div><dt>Credit left over</dt><dd><Money value={data.gstr3b.creditLeft} /></dd></div>
        </dl>

        {data.problems.length > 0 && (
          <div className={styles.notice}>
            <h2 className={styles.title}>Check before you file</h2>
            <ul>{data.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          </div>
        )}

        {filled.map((table) => (
          <Surface role="table-card" key={`${form}-${table.id}`}>
            <div className={styles.head}>
              <h2 className={styles.title}><span className={styles.box}>{table.box}</span>{table.title}</h2>
              <a href={csv(table)} download className={styles.download} aria-label={`Download ${table.title} as CSV`}>
                <Icons.download size={14} /> CSV
              </a>
            </div>
            <Table
              caption={table.title}
              columns={columnsOf(table)}
              rows={table.rows}
              rowKey={(row) => String(table.rows.indexOf(row))}
            />
          </Surface>
        ))}

        {empty.length > 0 && (
          <p className={styles.lead}>
            Nothing this time in: {empty.map((table) => `${table.box} ${table.title}`).join('; ')}.
          </p>
        )}

        {form === 'gstr3b' && (
          <p className={styles.lead}>
            The payment is for this period alone. Take off any credit you carried in, and compare your
            input credit with GSTR-2B on the portal before you file: you can claim only what your
            suppliers have reported.
          </p>
        )}

        <Closing data={data} />
      </div>
    </Surface>
  );
}

function Closing({ data }: { readonly data: Prepared }) {
  const keys = useKeys();
  const { can } = useSession();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');

  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: keys.scope });
    setAsking(false);
    setReason('');
  };
  const close = useMutation({
    mutationFn: () => api.post<unknown>('/returns/closed-periods', { from: data.period.from, to: data.period.to }),
    onSuccess: done,
  });
  const reopen = useMutation({
    mutationFn: (id: string) => api.post<unknown>(`/returns/closed-periods/${id}/reopen`, { reason }),
    onSuccess: done,
  });
  const failure = close.error ?? reopen.error;
  const fieldErrors = reopen.error instanceof ApiError ? reopen.error.fieldErrors.reason : undefined;

  return (
    <Surface role="panel">
      <h2 className={styles.title}>{data.closed ? `${data.period.label} is closed` : 'Filed it on the portal?'}</h2>
      <p className={styles.lead}>
        {data.closed
          ? `Closed on ${formatDate(data.closed.on)}. Nothing can be posted with a date in it, so your books stay as you filed them.`
          : data.over
            ? `Close ${data.period.label} so nobody can post into it by mistake. You can reopen it if you need to.`
            : `You can close ${data.period.label} once it is over.`}
      </p>
      {!data.closed && data.over && can('return:file') && (
        <Button variant="primary" loading={close.isPending} onClick={() => close.mutate()}>
          Close {data.period.label}
        </Button>
      )}
      {data.closed && can('return:unlock') && !asking && <Button onClick={() => setAsking(true)}>Reopen it</Button>}
      {data.closed && asking && (
        <div className={styles.controls}>
          <Field label="Why are you reopening it?" value={reason} onChange={(e) => setReason(e.target.value)} errors={fieldErrors} autoFocus />
          <Button variant="primary" loading={reopen.isPending} onClick={() => reopen.mutate(data.closed!.id)}>Reopen</Button>
          <Button onClick={() => { setAsking(false); reopen.reset(); }}>Cancel</Button>
        </div>
      )}
      {failure && !fieldErrors && <p className={styles.error} role="alert">{failure.message}</p>}
    </Surface>
  );
}
