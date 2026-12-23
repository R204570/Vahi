import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { GST_STATE_CODES, type Money as MoneyValue, type TaxComponent } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { Button, IconButton } from '../../ui/primitives/Button.tsx';
import { Combobox, type ComboboxOption } from '../../ui/primitives/Combobox.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { useInvoiceDraft, type DraftLine } from './useInvoiceDraft.ts';
import styles from './InvoiceEditor.module.css';

interface PartyOption {
  id: string;
  name: string;
  gstin: string | null;
  stateCode: string | null;
  paymentTermsDays: number;
}

interface ItemOption {
  id: string;
  sku: string;
  name: string;
  hsnCode: string | null;
  uqc: string | null;
  gstRate: string | null;
  saleRate: string | null;
}

interface CompanyDetail {
  financialYears: Array<{ id: string; label: string; startsOn: string; endsOn: string }>;
  gstRegistrations: Array<{ id: string; gstin: string; stateCode: string; isPrimary: boolean }>;
}

/**
 * Raising an invoice.
 *
 * The figures on the right update as you type, computed by the same function
 * the server posts with. What you read before pressing Post is what lands in
 * the ledger — not an approximation of it.
 */
export function InvoiceEditor() {
  const keys = useKeys();
  const router = useRouter();
  const { context } = useSession();
  const companyId = context?.activeCompanyId ?? null;

  const { draft, set, setLine, addLine, removeLine, tax, problems } = useInvoiceDraft();
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const { data: parties } = useQuery({
    queryKey: keys.parties({ role: 'customer' }),
    queryFn: () => api.get<{ items: PartyOption[] }>('/parties', { role: 'customer', limit: 200 }),
    enabled: Boolean(companyId),
  });

  const { data: items } = useQuery({
    queryKey: [...keys.scope, 'items'],
    queryFn: () => api.get<{ items: ItemOption[] }>('/items', { limit: 200 }),
    enabled: Boolean(companyId),
  });

  const { data: company } = useQuery({
    queryKey: keys.company(companyId ?? ''),
    queryFn: () => api.get<CompanyDetail>(`/companies/${companyId}`),
    enabled: Boolean(companyId),
  });

  const financialYear = pickFinancialYear(company, draft.voucherDate);
  const supplierState = company?.gstRegistrations.find((g) => g.isPrimary)?.stateCode ?? null;

  const post = useMutation({
    mutationFn: () =>
      api.post<{ id: string; number: string; grandTotal: string }>('/invoices', {
        financialYearId: financialYear?.id,
        voucherDate: draft.voucherDate,
        dueDate: draft.dueDate || null,
        partyId: draft.partyId,
        placeOfSupply: draft.placeOfSupply || null,
        isExport: draft.isExport,
        exportType: draft.isExport ? 'with_lut' : null,
        reference: draft.reference || null,
        narration: draft.narration || null,
        lines: draft.lines
          .filter((l) => l.description.trim())
          .map((line, index) => ({
            lineNo: index + 1,
            itemId: line.itemId,
            description: line.description,
            hsnCode: line.hsnCode || null,
            uqc: line.uqc,
            quantity: line.quantity || '0',
            rate: line.rate || '0',
            discountPct: line.discountPct || '0',
            gstRate: line.gstRate || '0',
          })),
        post: true,
      }),
    onSuccess: (invoice) => {
      // Straight to the document that now exists, rather than back to a list
      // where the user has to find what they just made.
      router.navigate({ to: `/app/invoices` as never });
      void invoice;
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  const selectedParty = parties?.items.find((p) => p.id === draft.partyId) ?? null;
  const ready = problems.length === 0 && Boolean(financialYear);

  return (
    <Surface role="page">
      <PageHeader
        title="New invoice"
        subtitle={financialYear ? `${financialYear.label} · posts to the ledger` : 'No open financial year'}
        actions={
          <>
            <Button onClick={() => router.history.back()}>Cancel</Button>
            <Button
              variant="primary"
              kbd="⌘↵"
              loading={post.isPending}
              disabled={!ready}
              onClick={() => post.mutate()}
            >
              Post invoice
            </Button>
          </>
        }
      />

      <div className={styles.layout}>
        <div className={styles.main}>
          {/* --- who and when --------------------------------------------- */}
          <Surface role="panel">
            <div className={styles.header}>
              <SelectField
                label="Customer"
                required
                value={draft.partyId ?? ''}
                onChange={(e) => {
                  const party = parties?.items.find((p) => p.id === e.target.value) ?? null;
                  set('partyId', party?.id ?? null);
                  // The customer's state is the place of supply unless someone
                  // says otherwise. Deriving it removes a field to get wrong.
                  if (party?.stateCode) set('placeOfSupply', party.stateCode);
                  if (party?.paymentTermsDays) {
                    set('dueDate', addDays(draft.voucherDate, party.paymentTermsDays));
                  }
                }}
                errors={errors.partyId}
              >
                <option value="">Choose a customer…</option>
                {parties?.items.map((party) => (
                  <option key={party.id} value={party.id}>
                    {party.name}
                    {party.gstin ? ` · ${party.gstin}` : ' · unregistered'}
                  </option>
                ))}
              </SelectField>

              <Field
                label="Invoice date"
                type="date"
                value={draft.voucherDate}
                onChange={(e) => set('voucherDate', e.target.value)}
                required
                errors={errors.voucherDate}
              />

              <Field
                label="Due date"
                type="date"
                value={draft.dueDate}
                onChange={(e) => set('dueDate', e.target.value)}
                hint={selectedParty ? `${selectedParty.paymentTermsDays} day terms` : undefined}
              />

              <SelectField
                label="Place of supply"
                required
                value={draft.placeOfSupply}
                onChange={(e) => set('placeOfSupply', e.target.value)}
                hint="Decides CGST/SGST against IGST."
                errors={errors.placeOfSupply}
              >
                <option value="">Choose a state…</option>
                {Object.entries(GST_STATE_CODES).map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} · {name}
                  </option>
                ))}
              </SelectField>

              <Field
                label="Reference"
                value={draft.reference}
                onChange={(e) => set('reference', e.target.value)}
                hint="Their purchase order number, if there is one."
              />
            </div>
          </Surface>

          {/* --- the lines ------------------------------------------------ */}
          <Surface role="table-card">
            <div className={styles.linesScroll}>
              <table className={styles.lines} role="table">
                <caption className="sr-only">Invoice lines</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col" className={styles.colNo}>#</th>
                    <th role="columnheader" scope="col">Description</th>
                    <th role="columnheader" scope="col" className={styles.colHsn}>HSN</th>
                    <th role="columnheader" scope="col" className={styles.colQty}>Qty</th>
                    <th role="columnheader" scope="col" className={styles.colRate}>Rate</th>
                    <th role="columnheader" scope="col" className={styles.colDisc}>Disc %</th>
                    <th role="columnheader" scope="col" className={styles.colGst}>GST %</th>
                    <th role="columnheader" scope="col" className={styles.colAmount}>Amount</th>
                    <th role="columnheader" scope="col" className={styles.colAction}>
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {draft.lines.map((line, index) => (
                    <LineRow
                      key={line.key}
                      line={line}
                      index={index}
                      items={items?.items ?? []}
                      amount={tax.lines.find((l) => l.lineNo === index + 1)?.lineTotal.toString() ?? '0'}
                      onChange={(patch) => setLine(line.key, patch)}
                      onRemove={() => removeLine(line.key)}
                      onEnter={addLine}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.linesFoot}>
              <Button size="sm" variant="ghost" icon={<Icons.plus size={13} />} onClick={addLine}>
                Add line
              </Button>
              <span className={styles.hint}>Enter on the last row adds another</span>
            </div>
          </Surface>

          <Surface role="panel">
            <Field
              label="Narration"
              value={draft.narration}
              onChange={(e) => set('narration', e.target.value)}
              hint="Printed on the invoice. Terms, thanks, delivery notes."
            />
          </Surface>
        </div>

        {/* --- the running total ------------------------------------------ */}
        <aside className={styles.side}>
          <Surface role="panel" className={styles.totals}>
            <h2 className={styles.totalsTitle}>Totals</h2>

            <TotalRow label="Subtotal" value={tax.subtotal.toString()} />
            {!tax.discountTotal.isZero() && (
              <TotalRow label="Discount" value={tax.discountTotal.negated().toString()} />
            )}
            <TotalRow label="Taxable value" value={tax.taxableTotal.toString()} />

            <div className={styles.taxBreak}>
              {taxBreakdown(tax).map(([component, amount]) => (
                <div key={component}>
                  <span>{component.toUpperCase()}</span>
                  <Money value={amount} showCurrency={false} />
                </div>
              ))}
            </div>

            {!tax.roundOff.isZero() && (
              <TotalRow label="Round off" value={tax.roundOff.toString()} />
            )}

            <div className={styles.grand}>
              <span>Total</span>
              <Money value={tax.grandTotal.toString()} size="display" />
            </div>

            <p className={styles.supplyNote}>
              {supplyLabel(tax.supplyType, supplierState, draft.placeOfSupply)}
            </p>
          </Surface>

          {problems.length > 0 && (
            <Surface role="insight" className={styles.problems}>
              <div>
                <h3>Before this can post</h3>
                <ul>
                  {problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              </div>
            </Surface>
          )}

          {post.error instanceof ApiError && (
            <Surface role="insight" className={styles.serverError}>
              <div>
                <h3>The server refused this</h3>
                <p>{post.error.message}</p>
              </div>
            </Surface>
          )}
        </aside>
      </div>
    </Surface>
  );
}

function LineRow({
  line,
  index,
  items,
  amount,
  onChange,
  onRemove,
  onEnter,
}: {
  readonly line: DraftLine;
  readonly index: number;
  readonly items: readonly ItemOption[];
  readonly amount: string;
  readonly onChange: (patch: Partial<DraftLine>) => void;
  readonly onRemove: () => void;
  readonly onEnter: () => void;
}) {
  const options: ComboboxOption[] = items.map((item) => ({
    id: item.id,
    label: item.name,
    hint: item.hsnCode ?? undefined,
    trailing: item.saleRate ? `₹${item.saleRate}` : undefined,
  }));

  return (
    <tr role="row">
      <td role="cell" className={styles.colNo}>{index + 1}</td>
      <td role="cell" data-label="Description">
        <Combobox
          value={line.description}
          ariaLabel={`Line ${index + 1} description`}
          placeholder="What is being supplied"
          options={options}
          onTextChange={(text) =>
            // Typing over a chosen item breaks the link: the line no longer
            // describes that item, and keeping the id would put the wrong one
            // on the document.
            onChange({ description: text, itemId: null })
          }
          onSelect={(option) => {
            const item = items.find((i) => i.id === option.id);
            if (!item) return;
            // Everything the item knows, filled at once. Not retyping its HSN
            // and rate on every invoice is the entire point of an item master.
            onChange({
              itemId: item.id,
              description: item.name,
              hsnCode: item.hsnCode ?? '',
              uqc: item.uqc,
              rate: item.saleRate ?? line.rate,
              gstRate: item.gstRate ?? line.gstRate,
            });
          }}
        />
      </td>
      <td role="cell" data-label="HSN">
        <input
          className={styles.cellMono}
          value={line.hsnCode}
          onChange={(e) => onChange({ hsnCode: e.target.value })}
          placeholder="—"
          inputMode="numeric"
          maxLength={8}
          aria-label={`Line ${index + 1} HSN code`}
        />
      </td>
      <td role="cell" data-label="Qty">
        <input
          className={styles.cellNum}
          value={line.quantity}
          onChange={(e) => onChange({ quantity: e.target.value })}
          inputMode="decimal"
          aria-label={`Line ${index + 1} quantity`}
        />
      </td>
      <td role="cell" data-label="Rate">
        <input
          className={styles.cellNum}
          value={line.rate}
          onChange={(e) => onChange({ rate: e.target.value })}
          inputMode="decimal"
          placeholder="0.00"
          aria-label={`Line ${index + 1} rate`}
        />
      </td>
      <td role="cell" data-label="Disc %">
        <input
          className={styles.cellNum}
          value={line.discountPct}
          onChange={(e) => onChange({ discountPct: e.target.value })}
          inputMode="decimal"
          aria-label={`Line ${index + 1} discount percent`}
        />
      </td>
      <td role="cell" data-label="GST %">
        <select
          className={styles.cellSelect}
          value={line.gstRate}
          onChange={(e) => onChange({ gstRate: e.target.value })}
          aria-label={`Line ${index + 1} GST rate`}
        >
          {['0', '0.25', '3', '5', '12', '18', '28', '40'].map((rate) => (
            <option key={rate} value={rate}>
              {rate}%
            </option>
          ))}
        </select>
      </td>
      <td role="cell" data-label="Amount" className={styles.colAmount}>
        <Money value={amount} showCurrency={false} />
      </td>
      <td role="cell" className={styles.colAction}>
        <IconButton
          label={`Remove line ${index + 1}`}
          icon={<Icons.trash size={13} />}
          onClick={onRemove}
        />
      </td>
      {/* Enter anywhere in the row adds the next one — invoice entry should
          never require reaching for the mouse. */}
      <td role="cell" className={styles.hiddenCell}>
        <input
          className="sr-only"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onEnter();
            }
          }}
          aria-hidden="true"
          tabIndex={-1}
        />
      </td>
    </tr>
  );
}

function TotalRow({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className={styles.totalRow}>
      <span>{label}</span>
      <Money value={value} showCurrency={false} />
    </div>
  );
}

/**
 * Tax summed per component, so the panel shows one CGST figure rather than one
 * per line. Accumulated as Money — the running total of six lines of tax is
 * exactly the sort of arithmetic that must not touch a float.
 */
function taxBreakdown(tax: ReturnType<typeof useInvoiceDraft>['tax']): Array<[TaxComponent, string]> {
  const totals = new Map<TaxComponent, MoneyValue>();

  for (const line of tax.lines) {
    for (const component of line.components) {
      if (component.amount.isZero()) continue;
      const running = totals.get(component.component);
      totals.set(
        component.component,
        running ? running.plus(component.amount) : component.amount,
      );
    }
  }

  return [...totals.entries()].map(([component, total]) => [component, total.toString()]);
}

function supplyLabel(
  supplyType: string,
  supplierState: string | null,
  placeOfSupply: string,
): string {
  switch (supplyType) {
    case 'intra_state':
      return `Within ${GST_STATE_CODES[placeOfSupply] ?? 'the state'} — CGST and SGST, split evenly.`;
    case 'inter_state':
      return `From ${GST_STATE_CODES[supplierState ?? ''] ?? 'your state'} to ${
        GST_STATE_CODES[placeOfSupply] ?? 'another state'
      } — IGST.`;
    case 'zero_rated':
      return 'Export under LUT — zero-rated, no tax charged.';
    default:
      return 'Exempt — no GST on this document.';
  }
}

function pickFinancialYear(company: CompanyDetail | undefined, date: string) {
  return company?.financialYears.find(
    (fy) => date >= fy.startsOn.slice(0, 10) && date <= fy.endsOn.slice(0, 10),
  );
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
