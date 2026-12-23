import { useQuery } from '@tanstack/react-query';
import { useKeys, useSession } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Badge } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Link } from '../../ui/primitives/Link.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';
import { formatDate, STATUS, type AssetRow } from './model.ts';
import styles from './Assets.module.css';

interface Register {
  items: AssetRow[];
  totals: { cost: string; writtenOff: string; bookValue: string };
  chargedTo: string | null;
  waiting: number;
}

const COLUMNS: readonly Column<AssetRow>[] = [
  {
    key: 'name',
    slot: 'title',
    header: 'Asset',
    render: (row) => (
      <Link to={`/app/assets/${row.id}`} className="table-link">
        {row.name}
      </Link>
    ),
  },
  { key: 'kind', slot: 'subtitle', header: 'Kind', render: (row) => row.categoryName },
  { key: 'code', header: 'Code', width: '10ch', render: (row) => <span data-numeric>{row.code}</span> },
  {
    key: 'bought',
    header: 'Bought',
    width: '13ch',
    render: (row) => <span data-numeric>{formatDate(row.acquiredOn)}</span>,
  },
  {
    key: 'cost',
    header: 'Cost',
    numeric: true,
    width: '15ch',
    render: (row) => <Money value={row.cost} showCurrency={false} />,
  },
  {
    key: 'written',
    header: 'Written off',
    numeric: true,
    width: '15ch',
    render: (row) => <Money value={row.writtenOff} showCurrency={false} />,
  },
  {
    key: 'value',
    slot: 'aside',
    header: 'Book value',
    numeric: true,
    width: '15ch',
    render: (row) => <Money value={row.bookValue} showCurrency={false} />,
  },
  {
    key: 'status',
    slot: 'note',
    header: 'Status',
    width: '16ch',
    render: (row) => (
      <Badge tone={STATUS[row.status].tone} dot>
        {STATUS[row.status].label}
      </Badge>
    ),
  },
];

/** What the business owns and uses, and what it is still worth in the books. */
export function AssetList() {
  const keys = useKeys();
  const { can } = useSession();
  const { data, isPending } = useQuery({
    queryKey: [...keys.scope, 'assets'],
    queryFn: () => api.get<Register>('/assets'),
  });
  const rows = data?.items ?? [];

  const add = can('asset:create') && (
    <Link to="/app/assets/new">
      <Button variant="primary" icon={<Icons.plus size={14} />}>Add an asset</Button>
    </Link>
  );

  return (
    <Surface role="page">
      <PageHeader
        title="Fixed assets"
        count={rows.length}
        subtitle="Things you keep and use, not things you sell"
        actions={
          <>
            <Link to="/app/assets/depreciation">
              <Button>Depreciation</Button>
            </Link>
            {add}
          </>
        }
      />

      {data && data.waiting > 0 && (
        <div className={styles.notice}>
          <p>
            {data.waiting === 1
              ? 'One bill line is booked as a fixed asset but is not on this list, so it is not being depreciated.'
              : `${data.waiting} bill lines are booked as fixed assets but are not on this list, so they are not being depreciated.`}
          </p>
          {can('asset:create') && (
            <Link to="/app/assets/new">
              <Button size="sm">Add from the bill</Button>
            </Link>
          )}
        </div>
      )}

      {data && rows.length > 0 && (
        <dl className={styles.figures}>
          <div>
            <dt>Cost</dt>
            <dd><Money value={data.totals.cost} /></dd>
          </div>
          <div>
            <dt>Written off so far</dt>
            <dd><Money value={data.totals.writtenOff} /></dd>
          </div>
          <div>
            <dt>Book value</dt>
            <dd><Money value={data.totals.bookValue} /></dd>
          </div>
          <div>
            <dt>Depreciation charged to</dt>
            <dd>{data.chargedTo ? formatDate(data.chargedTo) : 'Not yet'}</dd>
          </div>
        </dl>
      )}

      <Surface role="table-card" className={styles.list}>
        <Table
          caption="Fixed assets"
          columns={COLUMNS}
          rows={rows}
          rowKey={(row) => row.id}
          loading={isPending}
          empty={
            <>
              <h2>No fixed assets yet</h2>
              <p>
                Add the laptops, furniture, vehicles and machines you use. Their cost is spread
                over the years you use them, which lowers your profit and your tax.
              </p>
              {add}
            </>
          }
        />
      </Surface>
    </Surface>
  );
}
