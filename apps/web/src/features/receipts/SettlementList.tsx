import { useQuery } from '@tanstack/react-query';
import { useKeys } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Badge } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Link } from '../../ui/primitives/Link.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';
import { DIRECTIONS, type SettlementKind } from './directions.ts';

interface ReceiptRow {
  id: string;
  number: string | null;
  kind: string;
  voucherDate: string;
  reference: string | null;
  amount: string;
  unapplied: string;
  party: { id: string; name: string } | null;
}

export const ReceiptList = () => <SettlementList kind="receipt" />;
export const PaymentList = () => <SettlementList kind="payment" />;

function SettlementList({ kind }: { readonly kind: SettlementKind }) {
  const copy = DIRECTIONS[kind];
  const keys = useKeys();

  const { data, isPending } = useQuery({
    queryKey: [...keys.scope, 'settlements', kind],
    queryFn: () => api.get<{ items: ReceiptRow[] }>('/receipts', { kind }),
  });

  const rows = data?.items ?? [];

  const columns: readonly Column<ReceiptRow>[] = [
    {
      key: 'number',
      slot: 'title',
      header: 'Number',
      width: '16ch',
      render: (row) => <span data-numeric>{row.number ?? '—'}</span>,
    },
    {
      key: 'date',
      header: 'Date',
      width: '12ch',
      render: (row) => <span data-numeric>{row.voucherDate}</span>,
    },
    {
      key: 'party',
      slot: 'subtitle',
      header: copy.partyHeader,
      render: (row) => row.party?.name ?? <span data-muted>On account</span>,
    },
    {
      key: 'reference',
      header: 'Reference',
      width: '18ch',
      render: (row) => row.reference ?? <span data-muted>—</span>,
    },
    {
      key: 'amount',
      slot: 'aside',
      header: 'Amount',
      numeric: true,
      width: '16ch',
      render: (row) => <Money value={row.amount} />,
    },
    {
      key: 'unapplied',
      header: 'On account',
      numeric: true,
      width: '16ch',
      // Money moved and not yet attributed to a document. Worth its own
      // column: it is the figure somebody has to explain at month end.
      render: (row) =>
        Number(row.unapplied) > 0 ? (
          <Badge tone="warn">
            <Money value={row.unapplied} showCurrency={false} />
          </Badge>
        ) : (
          <span data-muted>—</span>
        ),
    },
  ];

  return (
    <Surface role="page">
      <PageHeader
        title={copy.title}
        count={rows.length}
        subtitle={copy.subtitle}
        actions={
          <Link to={`${copy.path}/new`}>
            <Button variant="primary" icon={<Icons.plus size={14} />}>
              {copy.newTitle}
            </Button>
          </Link>
        }
      />

      <Surface role="table-card">
        <Table
          caption={copy.title}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={isPending}
          empty={
            <>
              <h2>{copy.emptyTitle}</h2>
              <p>{copy.emptyBody}</p>
              <Link to={`${copy.path}/new`}>
                <Button variant="primary" icon={<Icons.plus size={14} />}>
                  {copy.newTitle}
                </Button>
              </Link>
            </>
          }
        />
      </Surface>
    </Surface>
  );
}
