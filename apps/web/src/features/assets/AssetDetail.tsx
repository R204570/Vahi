import { useMutation, useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from '@tanstack/react-router';
import { Money as MoneyValue, todayInIst } from '@vahi/contracts';
import { useState, type ReactNode } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { queryClient } from '../../lib/query.ts';
import { Badge } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Link } from '../../ui/primitives/Link.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { Table, type Column } from '../../ui/primitives/Table.tsx';
import { formatDate, parseAmount, STATUS, type AccountOption, type AssetRow } from './model.ts';
import styles from './Assets.module.css';

interface YearRow {
  year: string;
  opening: string;
  depreciation: string;
  closing: string;
}

interface AssetDetailData extends AssetRow {
  residualValue: string;
  lifeYears: number | null;
  statutoryLifeYears: number | null;
  method: 'slm' | 'wdv';
  wdvRate: string | null;
  lifeEndsOn: string | null;
  taxRate: number | null;
  halfRateFirstYear: boolean;
  source: 'bill' | 'direct' | 'opening';
  sourceVoucher: { id: string; number: string | null; reference: string | null } | null;
  charges: Array<{ from: string; to: string; amount: string }>;
  schedule: YearRow[];
  additional: { accepted: boolean; firstYear: string; secondYear: string | null } | null;
}

const YEARS: readonly Column<YearRow>[] = [
  { key: 'year', slot: 'title', header: 'Year', render: (row) => row.year },
  { key: 'opening', header: 'At the start', numeric: true, render: (row) => <Money value={row.opening} showCurrency={false} /> },
  { key: 'depreciation', slot: 'aside', header: 'Written off', numeric: true, render: (row) => <Money value={row.depreciation} showCurrency={false} /> },
  { key: 'closing', header: 'At the end', numeric: true, render: (row) => <Money value={row.closing} showCurrency={false} /> },
];

export function AssetDetail() {
  const keys = useKeys();
  const router = useRouter();
  const { can } = useSession();
  const { id } = useParams({ strict: false }) as { id: string };
  const [open, setOpen] = useState<'use' | 'sell' | 'remove' | 'undo' | null>(null);

  const { data: asset, error } = useQuery({
    queryKey: [...keys.scope, 'assets', id],
    queryFn: () => api.get<AssetDetailData>(`/assets/${id}`),
  });

  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: unknown }) =>
      api.post<unknown>(`/assets/${id}/${action}`, body ?? {}),
    onSuccess: async (_, { action }) => {
      // Gone from the list, so there is nothing here to refresh.
      if (action === 'remove') await router.navigate({ to: '/app/assets' as never });
      await queryClient.invalidateQueries({ queryKey: keys.scope });
      setOpen(null);
    },
  });
  const toggle = (panel: typeof open) => {
    act.reset();
    setOpen(open === panel ? null : panel);
  };

  if (!asset) {
    return (
      <Surface role="page">
        <PageHeader title="Asset" />
        <Surface role="panel">
          <p className={styles.note}>{error ? error.message : 'Loading…'}</p>
        </Surface>
      </Surface>
    );
  }

  const held = !asset.disposal;
  const mayPost = can('asset:post');
  const problem = act.error && (
    <p className={styles.error} role="alert">{act.error.message}</p>
  );

  return (
    <Surface role="page">
      <PageHeader
        title={asset.name}
        subtitle={`${asset.code} · ${asset.categoryName}`}
        actions={
          <>
            <Link to="/app/assets"><Button>Back</Button></Link>
            {asset.status === 'not_in_use' && can('asset:create') && (
              <Button variant="primary" onClick={() => toggle('use')}>Put to use</Button>
            )}
            {held && mayPost && <Button onClick={() => toggle('sell')}>Sell or scrap</Button>}
            {!held && mayPost && <Button onClick={() => toggle('undo')}>Undo the sale</Button>}
          </>
        }
      />

      <div className={styles.status}>
        <Badge tone={STATUS[asset.status].tone} dot>{STATUS[asset.status].label}</Badge>
      </div>

      <div className={styles.layout}>
        <div className={styles.stack}>
          {open === 'use' && (
            <PutToUse
              from={asset.acquiredOn}
              pending={act.isPending}
              problem={problem}
              onSave={(on) => act.mutate({ action: 'put-to-use', body: { on } })}
              onCancel={() => setOpen(null)}
            />
          )}
          {open === 'sell' && (
            <Sell
              asset={asset}
              pending={act.isPending}
              error={act.error}
              onSave={(body) => act.mutate({ action: 'dispose', body })}
              onCancel={() => setOpen(null)}
            />
          )}
          {open === 'undo' && (
            <Confirm
              title="Undo this sale?"
              body="A matching entry reverses it, and the asset is yours again."
              action="Undo the sale"
              pending={act.isPending}
              problem={problem}
              onYes={() => act.mutate({ action: 'undo-disposal' })}
              onNo={() => setOpen(null)}
            />
          )}

          <dl className={styles.figures}>
            <div><dt>Cost</dt><dd><Money value={asset.cost} /></dd></div>
            <div><dt>Written off</dt><dd><Money value={asset.writtenOff} /></dd></div>
            {asset.disposal ? (
              <div>
                <dt>{MoneyValue.of(asset.disposal.gain).isNegative() ? 'Loss on sale' : 'Profit on sale'}</dt>
                <dd><Money value={MoneyValue.of(asset.disposal.gain).abs().toString()} /></dd>
              </div>
            ) : (
              <div><dt>Book value</dt><dd><Money value={asset.bookValue} /></dd></div>
            )}
          </dl>

          {asset.additional && can('asset:approve') && (
            <Surface role="panel">
              <h2 className={styles.title}>An extra 20% for income tax</h2>
              <p className={styles.lead}>
                New machinery for manufacturing or power can claim <Money value={asset.additional.firstYear} />{' '}
                more in its first year
                {asset.additional.secondYear && (
                  <>, and <Money value={asset.additional.secondYear} /> the year after</>
                )}
                . It is not allowed under the lower flat tax rates or the new personal regime, so
                check with your CA. It changes the income-tax figure only.
              </p>
              <Button
                loading={act.isPending && open === null}
                onClick={() =>
                  act.mutate({ action: 'additional-depreciation', body: { accept: !asset.additional!.accepted } })
                }
              >
                {asset.additional.accepted ? 'Claimed. Stop claiming it' : 'Claim it'}
              </Button>
              {open === null && problem}
            </Surface>
          )}

          {asset.schedule.length > 0 && (
            <Surface role="table-card">
              <div className={styles.pad}>
                <h2 className={styles.title}>Year by year</h2>
                <p className={styles.lead}>What your books charge, to the end of its life.</p>
              </div>
              <Table caption="Depreciation by year" columns={YEARS} rows={asset.schedule} rowKey={(row) => row.year} />
            </Surface>
          )}

          {held && asset.charges.length === 0 && mayPost && (
            open === 'remove' ? (
              <Confirm
                title={`Remove ${asset.name}?`}
                body={
                  asset.source === 'bill'
                    ? 'The bill stays in your books. This only takes it off the asset list.'
                    : 'A matching entry reverses the one that brought it in.'
                }
                action="Remove it"
                pending={act.isPending}
                problem={problem}
                onYes={() => act.mutate({ action: 'remove' })}
                onNo={() => setOpen(null)}
              />
            ) : (
              <div>
                <Button variant="ghost" onClick={() => toggle('remove')}>Added by mistake? Remove it</Button>
              </div>
            )
          )}
        </div>

        <aside className={styles.side}>
          <Surface role="panel">
            <dl className={styles.facts}>
              <Fact label="Bought">{formatDate(asset.acquiredOn)}</Fact>
              {asset.taxRate !== null && (
                <Fact label="In use from">{asset.putToUseOn ? formatDate(asset.putToUseOn) : 'Not yet'}</Fact>
              )}
              {asset.identifier && <Fact label="Serial or reg. no.">{asset.identifier}</Fact>}
              {asset.lifeYears && <Fact label="Useful life">{asset.lifeYears} years</Fact>}
              {asset.lifeEndsOn && <Fact label="Fully written off by">{formatDate(asset.lifeEndsOn)}</Fact>}
              {asset.taxRate !== null && (
                <>
                  <Fact label="Worth at the end"><Money value={asset.residualValue} /></Fact>
                  <Fact label="Method">
                    {asset.method === 'slm' ? 'Equal amounts' : `Reducing balance, ${asset.wdvRate}%`}
                  </Fact>
                  <Fact label="Income-tax rate">
                    {asset.taxRate}%{asset.halfRateFirstYear && ', half in the first year'}
                  </Fact>
                </>
              )}
              {asset.sourceVoucher && (
                <Fact label={asset.source === 'bill' ? 'Bill' : 'Entry'}>
                  {asset.source === 'bill' ? (
                    <Link to={`/app/purchases/${asset.sourceVoucher.id}`} className="table-link">
                      {asset.sourceVoucher.reference ?? asset.sourceVoucher.number}
                    </Link>
                  ) : (
                    asset.sourceVoucher.number
                  )}
                </Fact>
              )}
              {asset.disposal && (
                <>
                  <Fact label={asset.status === 'sold' ? 'Sold on' : 'Scrapped on'}>{formatDate(asset.disposal.on)}</Fact>
                  <Fact label="For"><Money value={asset.disposal.value} /></Fact>
                  <Fact label="Book value then"><Money value={asset.disposal.bookValue} /></Fact>
                  <Fact label="Entry">{asset.disposal.number}</Fact>
                </>
              )}
            </dl>
          </Surface>

          {asset.charges.length > 0 && (
            <Surface role="panel">
              <h2 className={styles.title}>Charged so far</h2>
              <dl className={styles.facts}>
                {asset.charges.map((charge) => (
                  <Fact key={charge.to} label={`To ${formatDate(charge.to)}`}>
                    <Money value={charge.amount} showCurrency={false} />
                  </Fact>
                ))}
              </dl>
            </Surface>
          )}
        </aside>
      </div>
    </Surface>
  );
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Asked in the page, not in a browser dialog, so the reason fits beside it. */
export function Confirm({
  title,
  body,
  action,
  pending,
  problem,
  onYes,
  onNo,
}: {
  readonly title: string;
  readonly body: string;
  readonly action: string;
  readonly pending: boolean;
  readonly problem?: ReactNode;
  readonly onYes: () => void;
  readonly onNo: () => void;
}) {
  return (
    <Surface role="panel">
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.lead}>{body}</p>
      <div className={styles.actions}>
        <Button variant="danger" loading={pending} onClick={onYes}>{action}</Button>
        <Button onClick={onNo}>Keep it</Button>
      </div>
      {problem}
    </Surface>
  );
}

function PutToUse({
  from,
  pending,
  problem,
  onSave,
  onCancel,
}: {
  readonly from: string;
  readonly pending: boolean;
  readonly problem: ReactNode;
  readonly onSave: (on: string) => void;
  readonly onCancel: () => void;
}) {
  const [on, setOn] = useState(todayInIst());
  return (
    <Surface role="panel">
      <h2 className={styles.title}>When did you start using it?</h2>
      <p className={styles.lead}>Depreciation runs from this day.</p>
      <div className={styles.inline}>
        <Field label="In use from" type="date" min={from} value={on} onChange={(e) => setOn(e.target.value)} />
        <Button variant="primary" loading={pending} disabled={!on} onClick={() => onSave(on)}>Save</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
      {problem}
    </Surface>
  );
}

interface InvoiceOption {
  id: string;
  number: string | null;
  kind: string;
  status: string;
  voucherDate: string;
  party: { name: string } | null;
}

function Sell({
  asset,
  pending,
  error,
  onSave,
  onCancel,
}: {
  readonly asset: AssetDetailData;
  readonly pending: boolean;
  readonly error: Error | null;
  readonly onSave: (body: unknown) => void;
  readonly onCancel: () => void;
}) {
  const keys = useKeys();
  const { can } = useSession();
  const [on, setOn] = useState(todayInIst());
  const [value, setValue] = useState('');
  const [proceeds, setProceeds] = useState('');
  const [reference, setReference] = useState('');
  const scrapped = value !== '' && parseAmount(value).isZero();
  const errors = error instanceof ApiError ? error.fieldErrors : {};

  const { data: accounts } = useQuery({
    queryKey: [...keys.scope, 'cash-accounts'],
    queryFn: () => api.get<{ items: AccountOption[] }>('/accounts', { kind: 'cash,bank' }),
  });
  const { data: invoices } = useQuery({
    queryKey: keys.invoices({ status: 'posted' }),
    queryFn: () => api.get<{ items: InvoiceOption[] }>('/invoices', { status: 'posted' }),
    enabled: can('invoice:read'),
  });

  return (
    <Surface role="panel">
      <h2 className={styles.title}>Sell or scrap {asset.name}</h2>
      <p className={styles.lead}>
        Depreciation is charged up to that day, and whatever you got above or below the book value
        is a profit or a loss. If GST applies to the sale, make the invoice first and choose it
        here.
      </p>
      <div className={styles.fields}>
        <Field label="Date" type="date" required value={on} onChange={(e) => setOn(e.target.value)} errors={errors.on} />
        <Field
          label="Sold for"
          required
          mono
          inputMode="decimal"
          placeholder="0.00"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          hint="Before GST. Enter 0 if you threw it away."
          errors={errors.value}
        />
        {!scrapped && (
          <SelectField
            label="Money went to"
            required
            value={proceeds}
            onChange={(e) => setProceeds(e.target.value)}
            errors={errors.proceeds}
          >
            <option value="">Choose…</option>
            <optgroup label="Received in">
              {accounts?.items.map((account) => (
                <option key={account.id} value={`account:${account.id}`}>{account.name}</option>
              ))}
            </optgroup>
            <optgroup label="Billed on a GST invoice">
              {invoices?.items
                .filter((i) => i.kind === 'sales_invoice')
                .map((i) => (
                  <option key={i.id} value={`invoice:${i.id}`}>
                    {i.number} · {i.party?.name}
                  </option>
                ))}
            </optgroup>
          </SelectField>
        )}
        <Field label="Note" value={reference} onChange={(e) => setReference(e.target.value)} hint="Buyer, or why it was scrapped." />
      </div>
      <div className={styles.actions}>
        <Button
          variant="primary"
          loading={pending}
          disabled={!on || value === '' || (!scrapped && !proceeds)}
          onClick={() => {
            const [kind, target] = proceeds.split(':');
            onSave({
              on,
              value,
              reference: reference || null,
              proceeds: scrapped
                ? null
                : kind === 'invoice'
                  ? { kind, voucherId: target }
                  : { kind, accountId: target },
            });
          }}
        >
          {scrapped ? 'Scrap it' : 'Record the sale'}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
      {error && !Object.keys(errors).length && <p className={styles.error} role="alert">{error.message}</p>}
    </Surface>
  );
}
