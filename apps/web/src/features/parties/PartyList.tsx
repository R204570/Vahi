import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useKeys } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Badge } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { SearchInput } from '../../ui/primitives/SearchInput.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';

interface PartyRow {
  id: string;
  code: string;
  name: string;
  role: 'customer' | 'supplier' | 'both';
  gstin: string | null;
  stateCode: string | null;
  email: string | null;
  phone: string | null;
  paymentTermsDays: number;
  creditLimit: string | null;
}

export function PartyList() {
  const keys = useKeys();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<string | null>(null);

  const { data, isPending } = useQuery({
    queryKey: keys.parties({ search, role }),
    queryFn: () =>
      api.get<{ items: PartyRow[] }>('/parties', {
        q: search || undefined,
        role: role ?? undefined,
      }),
  });

  const rows = data?.items ?? [];

  const columns: readonly Column<PartyRow>[] = [
    { key: 'code', header: 'Code', width: '10ch', render: (r) => <span data-numeric>{r.code}</span> },
    { key: 'name', slot: 'title', header: 'Name', render: (r) => r.name },
    {
      key: 'gstin',
      slot: 'subtitle',
      header: 'GSTIN',
      width: '20ch',
      render: (r) =>
        r.gstin ? (
          <span data-numeric>{r.gstin}</span>
        ) : (
          // Worth saying plainly: an unregistered party changes the tax
          // treatment of every document raised against them.
          <Badge>Unregistered</Badge>
        ),
    },
    {
      key: 'role',
      slot: 'aside',
      header: 'Role',
      width: '12ch',
      render: (r) => <Badge tone={r.role === 'supplier' ? 'accent' : 'neutral'}>{r.role}</Badge>,
    },
    {
      key: 'terms',
      header: 'Terms',
      numeric: true,
      width: '10ch',
      render: (r) => <span data-numeric>{r.paymentTermsDays}d</span>,
    },
    {
      key: 'limit',
      header: 'Credit limit',
      numeric: true,
      width: '16ch',
      render: (r) => (r.creditLimit ? <Money value={r.creditLimit} /> : <span>—</span>),
    },
  ];

  return (
    <Surface role="page">
      <PageHeader
        title="Parties"
        count={rows.length}
        subtitle="Customers and suppliers"
        actions={
          <Button variant="primary" icon={<Icons.plus size={14} />}>
            New party
          </Button>
        }
      />

      <Surface role="table-card">
        <Surface role="toolbar">
          <SearchInput value={search} onChange={setSearch} placeholder="Search parties…" />
          <Button size="sm" variant={role === null ? 'primary' : 'ghost'} onClick={() => setRole(null)}>
            All
          </Button>
          <Button
            size="sm"
            variant={role === 'customer' ? 'primary' : 'ghost'}
            onClick={() => setRole('customer')}
          >
            Customers
          </Button>
          <Button
            size="sm"
            variant={role === 'supplier' ? 'primary' : 'ghost'}
            onClick={() => setRole('supplier')}
          >
            Suppliers
          </Button>
        </Surface>

        <Table
          caption="Customers and suppliers"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          loading={isPending}
          empty={
            <>
              <h2>No parties yet</h2>
              <p>
                Every party is also a ledger account, so adding one here is what
                makes their statement a single query later.
              </p>
            </>
          }
        />
      </Surface>
    </Surface>
  );
}
