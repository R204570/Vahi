import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useKeys } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Badge, statusLabel, statusTone } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Link } from '../../ui/primitives/Link.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';

interface BillRow {
  id: string;
  number: string | null;
  /** The supplier's own number — what a user actually recognises the bill by. */
  reference: string | null;
  kind: string;
  status: string;
  voucherDate: string;
  dueDate: string | null;
  grandTotal: string;
  taxTotal: string;
  isReverseCharge: boolean;
  party: { id: string; name: string; gstin: string | null } | null;
}

export function PurchaseList() {
  const keys = useKeys();
  const [status, setStatus] = useState<string | null>(null);

  const { data, isPending } = useQuery({
    queryKey: [...keys.scope, 'purchases', status],
    queryFn: () =>
      api.get<{ items: BillRow[] }>('/purchases', { status: status ?? undefined }),
  });

  const rows = data?.items ?? [];

  const columns: readonly Column<BillRow>[] = [
    {
      // The supplier's number leads, not ours: it is what appears on the paper
      // on the desk, and what GSTR-2B will be matched against.
      key: 'reference',
      slot: 'title',
      header: 'Supplier bill',
      width: '20ch',
      // Their number is the handle people reach for on a bill, so it is what
      // opens it — the same role our own number plays on an invoice.
      render: (row) => (
        <Link to={`/app/purchases/${row.id}`} className="table-link">
          <span data-numeric>{row.reference ?? '—'}</span>
        </Link>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      width: '12ch',
      render: (row) => <span data-numeric>{formatDate(row.voucherDate)}</span>,
    },
    {
      key: 'party',
      slot: 'subtitle',
      header: 'Supplier',
      render: (row) => row.party?.name ?? <span data-muted>No supplier</span>,
    },
    {
      key: 'itc',
      header: 'Input credit',
      numeric: true,
      width: '14ch',
      render: (row) => <Money value={row.taxTotal} showCurrency={false} />,
    },
    {
      key: 'total',
      slot: 'aside',
      header: 'Total',
      numeric: true,
      width: '16ch',
      render: (row) => <Money value={row.grandTotal} />,
    },
    {
      key: 'status',
      slot: 'note',
      header: 'Status',
      width: '18ch',
      render: (row) => (
        <>
          <Badge tone={statusTone(row.status)} dot>
            {statusLabel(row.status)}
          </Badge>
          {row.isReverseCharge && <Badge tone="warn">RCM</Badge>}
        </>
      ),
    },
  ];

  return (
    <Surface role="page">
      <PageHeader
        title="Purchases"
        count={rows.length}
        subtitle="Supplier bills and the input credit they carry"
        actions={
          <Link to="/app/purchases/new">
            <Button variant="primary" icon={<Icons.plus size={14} />}>
              Record a bill
            </Button>
          </Link>
        }
      />

      <Surface role="table-card">
        <Surface role="toolbar">
          <Button size="sm" variant={status === null ? 'primary' : 'ghost'} onClick={() => setStatus(null)}>
            All
          </Button>
          {['posted', 'draft'].map((value) => (
            <Button
              key={value}
              size="sm"
              variant={status === value ? 'primary' : 'ghost'}
              onClick={() => setStatus(value)}
            >
              {statusLabel(value)}
            </Button>
          ))}
        </Surface>

        <Table
          caption="Purchase bills"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={isPending}
          empty={
            <>
              <h2>No bills recorded</h2>
              <p>
                Record a supplier bill and its GST becomes input credit — an asset,
                not a liability. The supplier's own bill number is what GSTR-2B
                will match on.
              </p>
              <Link to="/app/purchases/new">
                <Button variant="primary" icon={<Icons.plus size={14} />}>
                  Record a bill
                </Button>
              </Link>
            </>
          }
        />
      </Surface>
    </Surface>
  );
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${d} ${months[Number(m) - 1]} ${y?.slice(2)}`;
}
