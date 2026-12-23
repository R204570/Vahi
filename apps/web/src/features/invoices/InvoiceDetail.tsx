import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { amountInWords, GST_STATE_CODES, Money as MoneyValue } from '@vahi/contracts';
import { useKeys } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Badge, statusLabel, statusTone } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Link } from '../../ui/primitives/Link.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import styles from './InvoiceDetail.module.css';

interface InvoiceDetailData {
  id: string;
  number: string | null;
  kind: string;
  status: string;
  voucherDate: string;
  dueDate: string | null;
  placeOfSupply: string | null;
  reference: string | null;
  narration: string | null;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  cessTotal: string;
  roundOff: string;
  grandTotal: string;
  settled: string;
  outstanding: string;
  party: { id: string; name: string; gstin: string | null; billingAddress: Record<string, unknown> } | null;
  supplier: {
    legalName: string;
    tradeName: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: Record<string, unknown>;
  };
  lines: Array<{
    lineNo: number;
    description: string;
    hsnCode: string | null;
    quantity: string;
    rate: string;
    discountAmount: string;
    taxableValue: string;
    gstRate: string;
    taxes: Array<{ component: string; rate: string; amount: string }>;
  }>;
  journal: Array<{
    lineNo: number;
    code: string;
    name: string;
    debit: string;
    credit: string;
    narration: string | null;
  }>;
  allocations: Array<{
    amount: string;
    settlement: { id: string; number: string | null; kind: string; voucherDate: string };
  }>;
}

/**
 * An invoice, opened.
 *
 * Three views of one document, in the order people ask for them: the commercial
 * face a customer sees, the settlement position, and the accounting entries an
 * auditor opens with. Putting the journal here rather than behind a separate
 * screen is deliberate — "which accounts did this touch" is the first question
 * asked about any document, and making someone derive it from the totals wastes
 * their afternoon.
 */
export function InvoiceDetail() {
  const keys = useKeys();
  const { id } = useParams({ strict: false }) as { id: string };

  const { data: invoice, isPending } = useQuery({
    queryKey: [...keys.scope, 'invoice', id],
    queryFn: () => api.get<InvoiceDetailData>(`/invoices/${id}`),
    enabled: Boolean(id),
  });

  if (isPending || !invoice) {
    return (
      <Surface role="page">
        <div className={styles.pageHead}>
          <PageHeader title="Invoice" />
        </div>
        <Surface role="panel">
          <p className={styles.loading}>Loading…</p>
        </Surface>
      </Surface>
    );
  }

  const outstanding = MoneyValue.of(invoice.outstanding);
  const isPaid = outstanding.isZero();

  return (
    <Surface role="page">
      <div className={styles.pageHead}>
        <PageHeader
          title={invoice.number ?? 'Draft invoice'}
          subtitle={`${invoice.party?.name ?? 'No party'} · ${formatDate(invoice.voucherDate)}`}
          actions={
            <>
              <Link to="/app/invoices">
                <Button>Back</Button>
              </Link>
              {/* The browser prints it. A server-rendered PDF for emailing needs
                  the render worker, which is a separate piece of work. */}
              <Button icon={<Icons.download size={14} />} onClick={() => window.print()}>
                Print
              </Button>
            </>
          }
        />
      </div>

      <div className={styles.status}>
        <Badge tone={statusTone(invoice.status)} dot>
          {statusLabel(invoice.status)}
        </Badge>
        {invoice.status === 'posted' &&
          (isPaid ? (
            <Badge tone="pos">Settled in full</Badge>
          ) : (
            <Badge tone="warn">
              <Money value={invoice.outstanding} showCurrency={false} /> outstanding
            </Badge>
          ))}
      </div>

      {/* --- the printable document ------------------------------------- */}
      <Surface role="panel" className={styles.document}>
        <header className={styles.docHead}>
          <div>
            <h2 className={styles.supplierName}>
              {invoice.supplier.tradeName ?? invoice.supplier.legalName}
            </h2>
            {invoice.supplier.tradeName && (
              <p className={styles.legalName}>{invoice.supplier.legalName}</p>
            )}
            {invoice.supplier.gstin && (
              <p className={styles.gstin}>GSTIN {invoice.supplier.gstin}</p>
            )}
          </div>

          <div className={styles.docTitle}>
            <span>Tax invoice</span>
            <dl>
              <div>
                <dt>Number</dt>
                <dd>{invoice.number ?? '—'}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{formatDate(invoice.voucherDate)}</dd>
              </div>
              {invoice.dueDate && (
                <div>
                  <dt>Due</dt>
                  <dd>{formatDate(invoice.dueDate)}</dd>
                </div>
              )}
            </dl>
          </div>
        </header>

        <section className={styles.parties}>
          <div>
            <h3>Billed to</h3>
            <p className={styles.partyName}>{invoice.party?.name ?? '—'}</p>
            {invoice.party?.gstin ? (
              <p className={styles.gstin}>GSTIN {invoice.party.gstin}</p>
            ) : (
              // Rule 46 requires the buyer's GSTIN only where they are
              // registered — saying so is clearer than an empty line.
              <p className={styles.unregistered}>Unregistered buyer</p>
            )}
          </div>
          <div>
            <h3>Place of supply</h3>
            <p className={styles.partyName}>
              {invoice.placeOfSupply
                ? `${invoice.placeOfSupply} · ${GST_STATE_CODES[invoice.placeOfSupply] ?? 'Unknown'}`
                : '—'}
            </p>
            {invoice.reference && <p className={styles.reference}>Ref {invoice.reference}</p>}
          </div>
        </section>

        <table className={styles.lines} data-stack role="table">
          <caption className="sr-only">Invoice lines</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col" className={styles.colNo}>#</th>
              <th role="columnheader" scope="col">Description</th>
              <th role="columnheader" scope="col" className={styles.colHsn}>HSN</th>
              <th role="columnheader" scope="col" className={styles.num}>Qty</th>
              <th role="columnheader" scope="col" className={styles.num}>Rate</th>
              <th role="columnheader" scope="col" className={styles.num}>Taxable</th>
              <th role="columnheader" scope="col" className={styles.num}>GST</th>
              <th role="columnheader" scope="col" className={styles.num}>Amount</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {invoice.lines.map((line) => {
              const tax = MoneyValue.sum(line.taxes.map((t) => MoneyValue.of(t.amount)));
              return (
                <tr role="row" key={line.lineNo}>
                  <td role="cell" data-slot="skip" className={styles.colNo}>{line.lineNo}</td>
                  <td role="cell" data-slot="title">{line.description}</td>
                  <td role="cell" data-label="HSN" className={styles.colHsn}>{line.hsnCode ?? '—'}</td>
                  <td role="cell" data-label="Qty" className={styles.num}>{trimZeros(line.quantity)}</td>
                  <td role="cell" data-label="Rate" className={styles.num}>
                    <Money value={line.rate} showCurrency={false} />
                  </td>
                  <td role="cell" data-label="Taxable" className={styles.num}>
                    <Money value={line.taxableValue} showCurrency={false} />
                  </td>
                  <td role="cell" data-label="GST" className={styles.num}>
                    {trimZeros(line.gstRate)}%
                    <span className={styles.taxAmount}>
                      <Money value={tax.toString()} showCurrency={false} />
                    </span>
                  </td>
                  <td role="cell" data-slot="aside" className={styles.num}>
                    <Money
                      value={MoneyValue.of(line.taxableValue).plus(tax).toString()}
                      showCurrency={false}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className={styles.totals}>
          <dl>
            <TotalLine label="Subtotal" value={invoice.subtotal} />
            {Number(invoice.discountTotal) > 0 && (
              <TotalLine label="Discount" value={`-${invoice.discountTotal}`} />
            )}
            {taxSummary(invoice).map(([component, amount]) => (
              <TotalLine key={component} label={component.toUpperCase()} value={amount} />
            ))}
            {Number(invoice.roundOff) !== 0 && (
              <TotalLine label="Round off" value={invoice.roundOff} />
            )}
          </dl>

          <div className={styles.grand}>
            <span>Total</span>
            <Money value={invoice.grandTotal} size="display" />
          </div>
        </div>

        {/* Rule 46 and PRD AC8. The one figure on the page that cannot be
            checked by adding a column up — and the one a court reads. */}
        <p className={styles.words}>{amountInWords(invoice.grandTotal)}</p>

        {invoice.narration && <p className={styles.narration}>{invoice.narration}</p>}

        <footer className={styles.docFoot}>
          <span>This is a computer-generated invoice.</span>
          <span className={styles.signature}>
            For {invoice.supplier.tradeName ?? invoice.supplier.legalName}
          </span>
        </footer>
      </Surface>

      {/* --- everything below is for us, not the customer ---------------- */}
      <div className={styles.internal}>
        <Surface role="table-card" className={styles.journalCard}>
          <Surface role="toolbar">
            <span className={styles.toolbarLabel}>Ledger entries</span>
          </Surface>
          <table className={styles.journal}>
            <caption className="sr-only">Journal entries for this invoice</caption>
            <thead>
              <tr>
                <th scope="col" className={styles.colHsn}>Code</th>
                <th scope="col">Account</th>
                <th scope="col" className={styles.num}>Debit</th>
                <th scope="col" className={styles.num}>Credit</th>
              </tr>
            </thead>
            <tbody>
              {invoice.journal.map((entry) => (
                <tr key={entry.lineNo}>
                  <td className={styles.colHsn} data-numeric>{entry.code}</td>
                  <td>{entry.name}</td>
                  <td className={styles.num}>
                    {Number(entry.debit) > 0 ? (
                      <Money value={entry.debit} showCurrency={false} />
                    ) : (
                      <span data-muted>—</span>
                    )}
                  </td>
                  <td className={styles.num}>
                    {Number(entry.credit) > 0 ? (
                      <Money value={entry.credit} showCurrency={false} />
                    ) : (
                      <span data-muted>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Surface>

        <Surface role="table-card" className={styles.journalCard}>
          <Surface role="toolbar">
            <span className={styles.toolbarLabel}>Settlement</span>
          </Surface>
          {invoice.allocations.length === 0 ? (
            <p className={styles.nothing}>Nothing received against this invoice yet.</p>
          ) : (
            <table className={styles.journal}>
              <caption className="sr-only">Receipts applied to this invoice</caption>
              <thead>
                <tr>
                  <th scope="col">Receipt</th>
                  <th scope="col">Date</th>
                  <th scope="col" className={styles.num}>Applied</th>
                </tr>
              </thead>
              <tbody>
                {invoice.allocations.map((allocation) => (
                  <tr key={allocation.settlement.id}>
                    <td data-numeric>{allocation.settlement.number ?? '—'}</td>
                    <td data-numeric>{formatDate(allocation.settlement.voucherDate)}</td>
                    <td className={styles.num}>
                      <Money value={allocation.amount} showCurrency={false} />
                    </td>
                  </tr>
                ))}
                <tr className={styles.settlementTotal}>
                  <td colSpan={2}>Outstanding</td>
                  <td className={styles.num}>
                    <Money value={invoice.outstanding} showCurrency={false} />
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </Surface>
      </div>
    </Surface>
  );
}

function TotalLine({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <Money value={value} showCurrency={false} />
      </dd>
    </div>
  );
}

/** Tax per component across the whole document, not per line. */
function taxSummary(invoice: InvoiceDetailData): Array<[string, string]> {
  const totals = new Map<string, MoneyValue>();
  for (const line of invoice.lines) {
    for (const tax of line.taxes) {
      const running = totals.get(tax.component);
      const amount = MoneyValue.of(tax.amount);
      totals.set(tax.component, running ? running.plus(amount) : amount);
    }
  }
  return [...totals.entries()].map(([component, total]) => [component, total.toString()]);
}

/** 10.0000 reads as 10; 2.5000 as 2.5. Trailing zeros are noise on a document. */
function trimZeros(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${d} ${months[Number(m) - 1]} ${y}`;
}
