import { useMutation, useQuery } from '@tanstack/react-query';
import { addDays, financialYearFromStart, financialYearOf, Money as MoneyValue, todayInIst } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { queryClient } from '../../lib/query.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Link } from '../../ui/primitives/Link.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';
import { Confirm } from './AssetDetail.tsx';
import { formatDate } from './model.ts';
import styles from './Assets.module.css';

interface PlannedLine {
  id: string;
  code: string;
  name: string;
  opening: string;
  depreciation: string;
  closing: string;
}
interface Preview {
  from: string;
  to: string;
  year: string;
  total: string;
  lines: PlannedLine[];
}
interface Run {
  id: string;
  from: string;
  to: string;
  total: string;
  status: 'posted' | 'reversed';
  number: string | null;
  undoneBy: string | null;
  assets: number;
  canUndo: boolean;
}
interface Block {
  key: string;
  label: string;
  opening: string;
  additionsFullRate: string;
  additionsHalfRate: string;
  deductions: string;
  depreciation: string;
  additionalDepreciation: string;
  closing: string;
}
interface TaxYear {
  startYear: number;
  label: string;
  blocks: Block[];
  tax: string;
  books: string;
  difference: string;
}

const figure = (value: string) => <Money value={value} showCurrency={false} />;

const PLANNED: readonly Column<PlannedLine>[] = [
  { key: 'name', slot: 'title', header: 'Asset', render: (row) => row.name },
  { key: 'opening', header: 'Value before', numeric: true, width: '16ch', render: (row) => figure(row.opening) },
  { key: 'depreciation', slot: 'aside', header: 'To charge', numeric: true, width: '16ch', render: (row) => figure(row.depreciation) },
  { key: 'closing', header: 'Value after', numeric: true, width: '16ch', render: (row) => figure(row.closing) },
];

const BLOCKS: readonly Column<Block>[] = [
  { key: 'label', slot: 'title', header: 'Block', render: (row) => row.label },
  { key: 'opening', header: 'On 1 April', numeric: true, render: (row) => figure(row.opening) },
  {
    key: 'added',
    header: 'Added',
    numeric: true,
    render: (row) => figure(MoneyValue.of(row.additionsFullRate).plus(MoneyValue.of(row.additionsHalfRate)).toString()),
  },
  { key: 'sold', header: 'Sold', numeric: true, render: (row) => figure(row.deductions) },
  {
    key: 'depreciation',
    slot: 'aside',
    header: 'Depreciation',
    numeric: true,
    render: (row) => figure(MoneyValue.of(row.depreciation).plus(MoneyValue.of(row.additionalDepreciation)).toString()),
  },
  { key: 'closing', header: 'On 31 March', numeric: true, render: (row) => figure(row.closing) },
];

/** The last month that is over: nobody charges depreciation for half of one. */
function lastMonthEnd(): string {
  return addDays(`${todayInIst().slice(0, 8)}01`, -1);
}

/**
 * Depreciation: charging it to the books, and the income-tax figure beside it.
 *
 * They are on one page because people take one for the other. Only the first
 * ever posts.
 */
export function Depreciation() {
  return (
    <Surface role="page">
      <PageHeader
        title="Depreciation"
        subtitle="What a year of use costs you"
        actions={<Link to="/app/assets"><Button>Back to assets</Button></Link>}
      />
      <div className={styles.stack}>
        <Charge />
        <Runs />
        <ForTax />
      </div>
    </Surface>
  );
}

function Charge() {
  const keys = useKeys();
  const { can } = useSession();
  const [to, setTo] = useState(lastMonthEnd);

  const { data, error, isFetching } = useQuery({
    queryKey: [...keys.scope, 'assets', 'preview', to],
    queryFn: () => api.get<Preview>('/assets/depreciation/preview', { to }),
    enabled: to !== '',
    // A refusal here is an answer ("already charged"), not a fault to retry.
    retry: false,
  });
  // A refused refresh keeps the last answer, which is about to be wrong.
  const preview = error ? undefined : data;
  const post = useMutation({
    mutationFn: () => api.post<{ number: string; total: string }>('/assets/depreciation', { to }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.scope }),
  });

  return (
    <Surface role="table-card">
      <div className={styles.pad}>
        <h2 className={styles.title}>Charge it to your books</h2>
        <p className={styles.lead}>
          Do this monthly, quarterly or once a year. It posts one entry, lowers your profit, and can
          be undone.
        </p>
        <div className={styles.inline}>
          <Field
            label="Up to"
            type="date"
            max={todayInIst()}
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              post.reset();
            }}
          />
          {can('asset:post') && (
            <Button
              variant="primary"
              loading={post.isPending}
              disabled={!preview?.lines.length || isFetching}
              onClick={() => post.mutate()}
            >
              Charge depreciation
            </Button>
          )}
        </div>
        {post.error && <p className={styles.error} role="alert">{post.error.message}</p>}
        {post.data && (
          <p className={styles.lead} role="status">
            Posted <Money value={post.data.total} /> as {post.data.number}.
          </p>
        )}
        {error && !post.data && <p className={styles.lead}>{error.message}</p>}
        {preview?.lines.length === 0 && (
          <p className={styles.lead}>Nothing to charge up to {formatDate(to)}.</p>
        )}
      </div>
      {preview && preview.lines.length > 0 && (
        <>
          <Table caption="Depreciation to be charged" columns={PLANNED} rows={preview.lines} rowKey={(row) => row.id} />
          <div className={`${styles.pad} ${styles.head}`}>
            <span className={styles.note}>
              {preview.year}, {formatDate(preview.from)} to {formatDate(preview.to)}
            </span>
            <strong><Money value={preview.total} /></strong>
          </div>
        </>
      )}
    </Surface>
  );
}

function Runs() {
  const keys = useKeys();
  const { can } = useSession();
  const [asking, setAsking] = useState<Run | null>(null);
  const { data } = useQuery({
    queryKey: [...keys.scope, 'assets', 'runs'],
    queryFn: () => api.get<{ items: Run[] }>('/assets/depreciation'),
  });
  const undo = useMutation({
    mutationFn: (run: Run) => api.post<unknown>(`/assets/depreciation/${run.id}/undo`, {}),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.scope });
      setAsking(null);
    },
  });

  if (!data?.items.length) return null;

  const columns: readonly Column<Run>[] = [
    {
      key: 'period',
      slot: 'title',
      header: 'Period',
      render: (run) => (
        <span className={run.status === 'reversed' ? styles.undone : undefined}>
          {formatDate(run.from)} to {formatDate(run.to)}
        </span>
      ),
    },
    {
      key: 'number',
      slot: 'subtitle',
      header: 'Entry',
      width: '24ch',
      render: (run) => (run.undoneBy ? `${run.number}, undone by ${run.undoneBy}` : run.number),
    },
    { key: 'assets', header: 'Assets', numeric: true, width: '10ch', render: (run) => run.assets },
    { key: 'total', slot: 'aside', header: 'Charged', numeric: true, width: '16ch', render: (run) => figure(run.total) },
    {
      key: 'undo',
      slot: 'note',
      header: <span className="sr-only">Undo</span>,
      width: '10ch',
      align: 'right',
      render: (run) =>
        run.canUndo && can('asset:post') ? (
          <Button size="sm" variant="ghost" onClick={() => { undo.reset(); setAsking(run); }}>Undo</Button>
        ) : null,
    },
  ];

  return (
    <>
      <Surface role="table-card">
        <div className={styles.pad}>
          <h2 className={styles.title}>Charged so far</h2>
        </div>
        <Table caption="Depreciation charged" columns={columns} rows={data.items} rowKey={(run) => run.id} />
      </Surface>
      {asking && (
        <Confirm
          title={`Undo the charge up to ${formatDate(asking.to)}?`}
          body="A matching entry reverses it. You can charge the same period again afterwards."
          action="Undo it"
          pending={undo.isPending}
          problem={undo.error && <p className={styles.error} role="alert">{undo.error.message}</p>}
          onYes={() => undo.mutate(asking)}
          onNo={() => setAsking(null)}
        />
      )}
    </>
  );
}

function ForTax() {
  const keys = useKeys();
  const now = financialYearOf(todayInIst()).startYear;
  const [year, setYear] = useState(now);
  const { data } = useQuery({
    queryKey: [...keys.scope, 'assets', 'tax', year],
    queryFn: () => api.get<TaxYear>('/assets/tax', { year }),
    placeholderData: (previous) => previous,
  });

  return (
    <Surface role="table-card">
      <div className={styles.pad}>
        <h2 className={styles.title}>For your income-tax return</h2>
        <p className={styles.lead}>
          Income tax has its own rates, so this figure differs from your books. It is worked out for
          the whole year from the same assets, and is never posted. Give it to your CA.
        </p>
        <div className={styles.inline}>
          <SelectField label="Financial year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[now, now - 1, now - 2].map((start) => (
              <option key={start} value={start}>{financialYearFromStart(start).label}</option>
            ))}
          </SelectField>
        </div>
      </div>
      {data && (data.blocks.length === 0 ? (
        <p className={styles.empty}>Nothing was in use in {data.label}.</p>
      ) : (
        <>
          <Table caption={`Income-tax depreciation, ${data.label}`} columns={BLOCKS} rows={data.blocks} rowKey={(row) => row.key} />
          <div className={styles.pad}>
            <dl className={styles.facts}>
              <div><dt>Income tax allows</dt><dd><Money value={data.tax} /></dd></div>
              <div><dt>Your books charge, for the full year</dt><dd><Money value={data.books} /></dd></div>
              <div>
                <dt>{MoneyValue.of(data.difference).isNegative() ? 'Less for tax' : 'More for tax'}</dt>
                <dd><Money value={MoneyValue.of(data.difference).abs().toString()} /></dd>
              </div>
            </dl>
          </div>
        </>
      ))}
    </Surface>
  );
}
