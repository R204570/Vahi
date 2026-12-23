import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { GST_STATE_CODES, Money as MoneyValue } from '@vahi/contracts';
import { useKeys } from '../../app/session.tsx';
import { api } from '../../lib/api.ts';
import { Badge, statusLabel, statusTone } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Link } from '../../ui/primitives/Link.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import styles from './PurchaseDetail.module.css';

interface PurchaseDetailData {
  id: string;
  number: string | null;
  reference: string | null;
  kind: string;
  status: string;
  voucherDate: string;
  dueDate: string | null;
  placeOfSupply: string | null;
  isReverseCharge: boolean;
  narration: string | null;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  cessTotal: string;
  roundOff: string;
  grandTotal: string;
  settled: string;
  outstanding: string;
  party: { id: string; name: string; gstin: string | null } | null;
  lines: Array<{
    lineNo: number;
    description: string;
    hsnCode: string | null;
    quantity: string;
    rate: string;
    discountAmount: string;
    taxableValue: string;
    gstRate: string;
    itcEligible: boolean;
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
 * A supplier bill, opened.
 *
 * Deliberately not the invoice view with the words swapped. An invoice is a
 * document we issue and must print correctly; a bill is a document we received
 * and must *account for* correctly, and the questions differ:
 *
 *   - how much input credit did this carry, and is it claimable
 *   - what did the supplier call it, since that is the number GSTR-2B matches
 *   - have we paid it
 *
 * So there is no print button and no "computer-generated" footer — printing
 * someone else's bill from our system produces a document that misrepresents
 * itself. The supplier's own paper is the primary record.
 */
export function PurchaseDetail() {
  const keys = useKeys();
  const { id } = useParams({ strict: false }) as { id: string };

  const { data: bill, isPending } = useQuery({
    queryKey: [...keys.scope, 'purchase', id],
    queryFn: () => api.get<PurchaseDetailData>(`/purchases/${id}`),
    enabled: Boolean(id),
  });

  if (isPending || !bill) {
    return (
      <Surface role="page">
        <div className={styles.pageHead}>
          <PageHeader title="Bill" />
        </div>
        <Surface role="panel">
          <p className={styles.loading}>Loading…</p>
        </Surface>
      </Surface>
    );
  }

  const outstanding = MoneyValue.of(bill.outstanding);
  const isPaid = outstanding.isZero();
  const credit = inputCredit(bill);
  // Only a bill is paid. A return or a debit note runs the other way.
  const canPay = bill.kind === 'purchase_bill' && bill.status === 'posted' && !isPaid;

  return (
    <Surface role="page">
      <div className={styles.pageHead}>
        <PageHeader
          title={bill.reference ? `Bill ${bill.reference}` : (bill.number ?? 'Draft bill')}
          subtitle={`${bill.party?.name ?? 'No supplier'} · ${formatDate(bill.voucherDate)}`}
          actions={
            <>
              <Link to="/app/purchases">
                <Button>Back</Button>
              </Link>
              {canPay && bill.party && (
                <Link to="/app/payments/new" search={{ party: bill.party.id, bill: bill.id }}>
                  <Button variant="primary">Pay this bill</Button>
                </Link>
              )}
            </>
          }
        />
      </div>

      <div className={styles.status}>
        <Badge tone={statusTone(bill.status)} dot>
          {statusLabel(bill.status)}
        </Badge>
        {bill.status === 'posted' &&
          (isPaid ? (
            <Badge tone="pos">Paid in full</Badge>
          ) : (
            <Badge tone="warn">
              <Money value={bill.outstanding} showCurrency={false} /> owed
            </Badge>
          ))}
        {bill.isReverseCharge && <Badge tone="warn">Reverse charge</Badge>}
      </div>

      {/* The figure the whole document exists for. Given its own panel at the
          top because everything else here is a means of arriving at it. */}
      <Surface role="panel" className={styles.creditPanel}>
        <div className={styles.creditFigure}>
          <span className={styles.creditLabel}>Input tax credit</span>
          <Money value={credit} size="display" />
        </div>
        <p className={styles.creditNote}>
          {bill.isReverseCharge ? (
            <>
              Reverse charge: the tax is ours to pay and ours to claim, so both
              legs are booked. The credit is available in the same period the
              liability is discharged.
            </>
          ) : bill.party?.gstin ? (
            <>
              Claimable once {bill.party.name} files this bill and it appears in
              your GSTR-2B. Their bill number{' '}
              <strong>{bill.reference ?? 'is not recorded'}</strong> is what the
              matching runs on.
            </>
          ) : (
            <>
              This supplier has no GSTIN recorded, so no input credit arises —
              the tax on an unregistered purchase is a cost, not a credit.
            </>
          )}
        </p>
      </Surface>

      <Surface role="panel" className={styles.document}>
        <section className={styles.parties}>
          <div>
            <h3>Supplier</h3>
            <p className={styles.partyName}>{bill.party?.name ?? '—'}</p>
            {bill.party?.gstin ? (
              <p className={styles.gstin}>GSTIN {bill.party.gstin}</p>
            ) : (
              <p className={styles.unregistered}>Unregistered supplier</p>
            )}
          </div>
          <div>
            {/* Theirs, not ours. The internal number is an index; this is the
                number an officer and GSTR-2B both refer to. */}
            <h3>Their bill number</h3>
            <p className={styles.partyName} data-numeric>
              {bill.reference ?? '—'}
            </p>
            {bill.number && <p className={styles.reference}>Filed here as {bill.number}</p>}
          </div>
          <div>
            <h3>Place of supply</h3>
            <p className={styles.partyName}>
              {bill.placeOfSupply
                ? `${bill.placeOfSupply} · ${GST_STATE_CODES[bill.placeOfSupply] ?? 'Unknown'}`
                : '—'}
            </p>
            {bill.dueDate && <p className={styles.reference}>Due {formatDate(bill.dueDate)}</p>}
          </div>
        </section>

        <table className={styles.lines} data-stack role="table">
          <caption className="sr-only">Bill lines</caption>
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
            {bill.lines.map((line) => {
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
                      value={
                        bill.isReverseCharge
                          ? line.taxableValue
                          : MoneyValue.of(line.taxableValue).plus(tax).toString()
                      }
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
            <TotalLine label="Subtotal" value={bill.subtotal} />
            {Number(bill.discountTotal) > 0 && (
              <TotalLine label="Discount" value={`-${bill.discountTotal}`} />
            )}
            {taxSummary(bill).map(([component, amount]) => (
              <TotalLine
                key={component}
                label={`${component.toUpperCase()}${bill.isReverseCharge ? ' · paid by you, not the supplier' : ''}`}
                value={amount}
              />
            ))}
            {Number(bill.roundOff) !== 0 && <TotalLine label="Round off" value={bill.roundOff} />}
          </dl>

          <div className={styles.grand}>
            <span>{bill.isReverseCharge ? 'Payable to supplier' : 'Total'}</span>
            <Money value={bill.grandTotal} size="display" />
          </div>
        </div>

        {bill.narration && <p className={styles.narration}>{bill.narration}</p>}
      </Surface>

      <div className={styles.internal}>
        <Surface role="table-card" className={styles.journalCard}>
          <Surface role="toolbar">
            <span className={styles.toolbarLabel}>Ledger entries</span>
          </Surface>
          <table className={styles.journal}>
            <caption className="sr-only">Journal entries for this bill</caption>
            <thead>
              <tr>
                <th scope="col" className={styles.colHsn}>Code</th>
                <th scope="col">Account</th>
                <th scope="col" className={styles.num}>Debit</th>
                <th scope="col" className={styles.num}>Credit</th>
              </tr>
            </thead>
            <tbody>
              {bill.journal.map((entry) => (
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
            <span className={styles.toolbarLabel}>Payments</span>
          </Surface>
          {bill.allocations.length === 0 ? (
            <p className={styles.nothing}>Nothing paid against this bill yet.</p>
          ) : (
            <table className={styles.journal}>
              <caption className="sr-only">Payments applied to this bill</caption>
              <thead>
                <tr>
                  <th scope="col">Payment</th>
                  <th scope="col">Date</th>
                  <th scope="col" className={styles.num}>Applied</th>
                </tr>
              </thead>
              <tbody>
                {bill.allocations.map((allocation) => (
                  <tr key={allocation.settlement.id}>
                    <td data-numeric>{allocation.settlement.number ?? '—'}</td>
                    <td data-numeric>{formatDate(allocation.settlement.voucherDate)}</td>
                    <td className={styles.num}>
                      <Money value={allocation.amount} showCurrency={false} />
                    </td>
                  </tr>
                ))}
                <tr className={styles.settlementTotal}>
                  <td colSpan={2}>Still owed</td>
                  <td className={styles.num}>
                    <Money value={bill.outstanding} showCurrency={false} />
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

/**
 * What this bill is worth as credit.
 *
 * Cess is excluded deliberately: compensation cess is creditable only against
 * cess, never against CGST, SGST or IGST, so adding it to one figure would
 * overstate what can actually be set off against output tax.
 */
function inputCredit(bill: PurchaseDetailData): string {
  if (!bill.isReverseCharge && !bill.party?.gstin) return '0';

  // GST the law blocks was added to the cost when the bill posted.
  const claimable = bill.lines.filter((line) => line.itcEligible).flatMap((line) =>
    line.taxes
      .filter((tax) => tax.component !== 'cess')
      .map((tax) => MoneyValue.of(tax.amount)),
  );
  return MoneyValue.sum(claimable).toString();
}

/** Tax per component across the whole document, not per line. */
function taxSummary(bill: PurchaseDetailData): Array<[string, string]> {
  const totals = new Map<string, MoneyValue>();
  for (const line of bill.lines) {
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
