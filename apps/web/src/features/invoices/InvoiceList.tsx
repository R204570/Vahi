import { useQuery } from '@tanstack/react-query';
import { VOUCHER_KIND_LABELS, type VoucherKind } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Link } from '../../ui/primitives/Link.tsx';
import { Badge, statusLabel, statusTone } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';

interface InvoiceRow {
  id: string;
  number: string | null;
  kind: VoucherKind;
  status: string;
  voucherDate: string;
  dueDate: string | null;
  grandTotal: string;
  taxTotal: string;
  party: { id: string; name: string; gstin: string | null } | null;
}

const STATUSES = ['posted', 'draft', 'pending_approval', 'cancelled'] as const;

export function InvoiceList() {
  const keys = useKeys();
  const [status, setStatus] = useState<string | null>(null);

  const { data, isPending } = useQuery({
    queryKey: keys.invoices({ status }),
    queryFn: () =>
      api.get<{ items: InvoiceRow[]; nextCursor: string | null }>('/invoices', {
        status: status ?? undefined,
      }),
  });

  const rows = data?.items ?? [];

  const columns: readonly Column<InvoiceRow>[] = [
    {
      key: 'number',
      slot: 'title',
      header: 'Number',
      width: '18ch',
      // The number is the handle people reach for, so it is what opens the
      // document rather than a separate action column.
      render: (row) => (
        <Link to={`/app/invoices/${row.id}`} className="table-link">
          <span data-numeric>{row.number ?? 'Draft'}</span>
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
      header: 'Party',
      render: (row) => row.party?.name ?? <span data-muted>No party</span>,
    },
    {
      key: 'kind',
      header: 'Type',
      width: '16ch',
      render: (row) => VOUCHER_KIND_LABELS[row.kind] ?? row.kind,
    },
    {
      key: 'tax',
      header: 'Tax',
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
      width: '14ch',
      render: (row) => (
        <Badge tone={statusTone(row.status)} dot>
          {statusLabel(row.status)}
        </Badge>
      ),
    },
  ];

  return (
    <Surface role="page">
      <PageHeader
        title="Invoices"
        count={rows.length}
        subtitle="Sales documents · current financial year"
        actions={
          <Link to="/app/invoices/new">
            <Button variant="primary" icon={<Icons.plus size={14} />} kbd="N">
              New invoice
            </Button>
          </Link>
        }
      />

      <Surface role="table-card">
        <Surface role="toolbar">
          <FilterChip active={status === null} onClick={() => setStatus(null)}>
            All
          </FilterChip>
          {STATUSES.map((value) => (
            <FilterChip key={value} active={status === value} onClick={() => setStatus(value)}>
              {statusLabel(value)}
            </FilterChip>
          ))}
        </Surface>

        <Table
          caption="Sales invoices"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={isPending}
          empty={
            <>
              <h2>No invoices yet</h2>
              <p>
                Raise your first one and it will be numbered, taxed and posted to the
                ledger in a single step.
              </p>
              <Link to="/app/invoices/new">
                <Button variant="primary" icon={<Icons.plus size={14} />}>
                  New invoice
                </Button>
              </Link>
            </>
          }
        />
      </Surface>
    </Surface>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  readonly active: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <Button size="sm" variant={active ? 'primary' : 'ghost'} onClick={onClick} aria-pressed={active}>
      {children}
    </Button>
  );
}

/** dd MMM yy — short, unambiguous, and not the American ordering. */
function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${d} ${months[Number(m) - 1]} ${y?.slice(2)}`;
}
