import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { GST_STATE_CODES, Money as MoneyValue } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { Button, IconButton } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { useInvoiceDraft, type DraftLine } from '../invoices/useInvoiceDraft.ts';
import styles from '../invoices/InvoiceEditor.module.css';

interface SupplierOption {
  id: string;
  name: string;
  gstin: string | null;
  stateCode: string | null;
  paymentTermsDays: number;
}

interface AccountOption {
  id: string;
  code: string;
  name: string;
  accountKind: string;
  isSystem: boolean;
  group: { nature: string };
}

interface CompanyDetail {
  financialYears: Array<{ id: string; label: string; startsOn: string; endsOn: string }>;
  gstRegistrations: Array<{ id: string; gstin: string; stateCode: string; isPrimary: boolean }>;
}

/**
 * Recording a supplier bill.
 *
 * Shares the invoice editor's draft hook and stylesheet on purpose: the two
 * documents are the same shape, and a second copy of the line-grid logic would
 * drift from the first. What differs is meaning, and the differences are made
 * explicit on screen — the supplier's bill number leads, the tax is described
 * as credit you can claim rather than tax you owe, and reverse charge is a
 * visible choice with its consequence spelled out.
 */
export function PurchaseEditor() {
  const keys = useKeys();
  const router = useRouter();
  const { context } = useSession();
  const companyId = context?.activeCompanyId ?? null;

  const { draft, set, setLine, addLine, removeLine, tax, problems } = useInvoiceDraft();
  const [reference, setReference] = useState('');
  const [reverseCharge, setReverseCharge] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const { data: suppliers } = useQuery({
    queryKey: keys.parties({ role: 'supplier' }),
    queryFn: () => api.get<{ items: SupplierOption[] }>('/parties', { role: 'supplier', limit: 200 }),
    enabled: Boolean(companyId),
  });

  const { data: company } = useQuery({
    queryKey: keys.company(companyId ?? ''),
    queryFn: () => api.get<CompanyDetail>(`/companies/${companyId}`),
    enabled: Boolean(companyId),
  });

  const { data: accounts } = useQuery({
    queryKey: [...keys.scope, 'accounts', 'bill'],
    queryFn: () => api.get<{ items: AccountOption[] }>('/accounts', { kind: 'general,fixed_asset' }),
    enabled: Boolean(companyId),
  });
  const assetAccounts = accounts?.items.filter((a) => a.accountKind === 'fixed_asset') ?? [];
  const expenseAccounts =
    accounts?.items.filter(
      (a) => a.accountKind === 'general' && a.group.nature === 'expense' && !a.isSystem,
    ) ?? [];
  const buysAsset = draft.lines.some((line) =>
    assetAccounts.some((account) => account.id === line.ledgerAccountId),
  );

  // Blocked GST is money spent, not credit, so the two are never one figure.
  const gst = (claimed: boolean) =>
    MoneyValue.sum(
      tax.lines
        .filter((l) => draft.lines[l.lineNo - 1]?.itcEligible === claimed)
        .flatMap((l) => l.components.map((c) => c.amount)),
    );
  const blocked = gst(false);

  const financialYear = company?.financialYears.find(
    (fy) =>
      draft.voucherDate >= fy.startsOn.slice(0, 10) && draft.voucherDate <= fy.endsOn.slice(0, 10),
  );

  const post = useMutation({
    mutationFn: () =>
      api.post<{ id: string; number: string }>('/purchases', {
        kind: 'purchase_bill',
        financialYearId: financialYear?.id,
        voucherDate: draft.voucherDate,
        dueDate: draft.dueDate || null,
        partyId: draft.partyId,
        placeOfSupply: draft.placeOfSupply,
        reference,
        isReverseCharge: reverseCharge,
        narration: draft.narration || null,
        lines: draft.lines
          .filter((l) => l.description.trim())
          .map((line, index) => ({
            lineNo: index + 1,
            itemId: line.itemId,
            description: line.description,
            hsnCode: line.hsnCode || null,
            quantity: line.quantity || '0',
            rate: line.rate || '0',
            discountPct: line.discountPct || '0',
            gstRate: line.gstRate || '0',
            ledgerAccountId: line.ledgerAccountId,
            itcEligible: line.itcEligible,
          })),
        post: true,
      }),
    onSuccess: () => router.navigate({ to: '/app/purchases' as never }),
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  // The server requires the supplier's number; saying so here saves a round trip.
  const allProblems = [
    ...problems.filter((p) => !p.includes('customer')),
    ...(draft.partyId ? [] : ['Choose the supplier this bill is from.']),
    ...(reference.trim() ? [] : ["Enter the supplier's bill number — GSTR-2B matches on it."]),
  ];
  const ready = allProblems.length === 0 && Boolean(financialYear);

  return (
    <Surface role="page">
      <PageHeader
        title="Record a bill"
        subtitle={
          financialYear ? `${financialYear.label} · claims input credit` : 'No open financial year'
        }
        actions={
          <>
            <Button onClick={() => router.history.back()}>Cancel</Button>
            <Button
              variant="primary"
              loading={post.isPending}
              disabled={!ready}
              onClick={() => post.mutate()}
            >
              Post bill
            </Button>
          </>
        }
      />

      <div className={styles.layout}>
        <div className={styles.main}>
          <Surface role="panel">
            <div className={styles.header}>
              <SelectField
                label="Supplier"
                required
                value={draft.partyId ?? ''}
                onChange={(e) => {
                  const supplier = suppliers?.items.find((s) => s.id === e.target.value) ?? null;
                  set('partyId', supplier?.id ?? null);
                  if (supplier?.stateCode) set('placeOfSupply', supplier.stateCode);
                }}
                errors={errors.partyId}
              >
                <option value="">Choose a supplier…</option>
                {suppliers?.items.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                    {supplier.gstin ? ` · ${supplier.gstin}` : ' · unregistered'}
                  </option>
                ))}
              </SelectField>

              <Field
                label="Supplier's bill number"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                required
                mono
                hint="Theirs, not ours. GSTR-2B matches on it."
                errors={errors.reference}
              />

              <Field
                label="Bill date"
                type="date"
                value={draft.voucherDate}
                onChange={(e) => set('voucherDate', e.target.value)}
                required
                errors={errors.voucherDate}
              />

              <SelectField
                label="Place of supply"
                required
                value={draft.placeOfSupply}
                onChange={(e) => set('placeOfSupply', e.target.value)}
                hint="Decides whether the credit is CGST/SGST or IGST."
                errors={errors.placeOfSupply}
              >
                <option value="">Choose a state…</option>
                {Object.entries(GST_STATE_CODES).map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} · {name}
                  </option>
                ))}
              </SelectField>
            </div>

            <label className={styles.rcm}>
              <input
                type="checkbox"
                checked={reverseCharge}
                onChange={(e) => setReverseCharge(e.target.checked)}
              />
              <span>
                <strong>Reverse charge applies</strong>
                <em>
                  The supplier charges no tax. You owe it and may claim it back — both
                  are recorded, and they net to nothing in cash.
                </em>
              </span>
            </label>
          </Surface>

          <Surface role="table-card">
            <div className={styles.linesScroll}>
              <table className={styles.lines} role="table">
                <caption className="sr-only">Bill lines</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col" className={styles.colNo}>#</th>
                    <th role="columnheader" scope="col">Description</th>
                    <th role="columnheader" scope="col" className={styles.colHsn}>HSN</th>
                    <th role="columnheader" scope="col" className={styles.colQty}>Qty</th>
                    <th role="columnheader" scope="col" className={styles.colRate}>Rate</th>
                    <th role="columnheader" scope="col" className={styles.colGst}>GST %</th>
                    <th role="columnheader" scope="col" className={styles.colAmount}>Amount</th>
                    <th role="columnheader" scope="col" className={styles.colAction}>
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {draft.lines.map((line, index) => (
                    <BillLine
                      key={line.key}
                      line={line}
                      index={index}
                      assetAccounts={assetAccounts}
                      expenseAccounts={expenseAccounts}
                      amount={
                        tax.lines.find((l) => l.lineNo === index + 1)?.lineTotal.toString() ?? '0'
                      }
                      onChange={(patch) => setLine(line.key, patch)}
                      onRemove={() => removeLine(line.key)}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.linesFoot}>
              <Button size="sm" variant="ghost" icon={<Icons.plus size={13} />} onClick={addLine}>
                Add line
              </Button>
              {buysAsset && (
                <span className={styles.footNote}>
                  After posting, add it under Fixed assets so it is depreciated.
                </span>
              )}
            </div>
          </Surface>
        </div>

        <aside className={styles.side}>
          <Surface role="panel" className={styles.totals}>
            <h2 className={styles.totalsTitle}>Totals</h2>

            <div className={styles.totalRow}>
              <span>Taxable value</span>
              <Money value={tax.taxableTotal.toString()} showCurrency={false} />
            </div>

            <div className={styles.taxBreak}>
              <div>
                <span>INPUT CREDIT</span>
                <Money value={gst(true).toString()} showCurrency={false} />
              </div>
              {!blocked.isZero() && (
                <div>
                  <span>GST ADDED TO COST</span>
                  <Money value={blocked.toString()} showCurrency={false} />
                </div>
              )}
            </div>

            <div className={styles.grand}>
              <span>{reverseCharge ? 'Payable to supplier' : 'Total'}</span>
              <Money
                value={
                  reverseCharge ? tax.taxableTotal.toString() : tax.grandTotal.toString()
                }
                size="display"
              />
            </div>

            <p className={styles.supplyNote}>
              {reverseCharge
                ? 'Under reverse charge you pay the supplier the taxable value only. The tax is recorded twice — once as a liability you owe, once as credit you may claim.'
                : 'GST on a bill is credit you can claim. Untick it where the law blocks the credit, as on most cars, food and club fees: it is then added to the cost.'}
            </p>
          </Surface>

          {allProblems.length > 0 && (
            <Surface role="insight" className={styles.problems}>
              <div>
                <h3>Before this can post</h3>
                <ul>
                  {allProblems.map((problem) => (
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

function BillLine({
  line,
  index,
  assetAccounts,
  expenseAccounts,
  amount,
  onChange,
  onRemove,
}: {
  readonly line: DraftLine;
  readonly index: number;
  readonly assetAccounts: readonly AccountOption[];
  readonly expenseAccounts: readonly AccountOption[];
  readonly amount: string;
  readonly onChange: (patch: Partial<DraftLine>) => void;
  readonly onRemove: () => void;
}) {
  return (
    <tr role="row">
      <td role="cell" className={styles.colNo}>{index + 1}</td>
      <td role="cell" data-label="Description">
        <input
          className={styles.cell}
          value={line.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="What was supplied"
          aria-label={`Line ${index + 1} description`}
        />
        <div className={styles.booking}>
          <select
            className={styles.cellAccount}
            value={line.ledgerAccountId ?? ''}
            onChange={(e) => onChange({ ledgerAccountId: e.target.value || null })}
            aria-label={`Line ${index + 1}, booked to`}
          >
            <option value="">Purchases (stock)</option>
            <optgroup label="Expenses">
              {expenseAccounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </optgroup>
            <optgroup label="Fixed assets">
              {assetAccounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </optgroup>
          </select>
          <label className={styles.claim}>
            <input
              type="checkbox"
              checked={line.itcEligible}
              onChange={(e) => onChange({ itcEligible: e.target.checked })}
            />
            Claim GST
          </label>
        </div>
      </td>
      <td role="cell" data-label="HSN">
        <input
          className={styles.cellMono}
          value={line.hsnCode}
          onChange={(e) => onChange({ hsnCode: e.target.value })}
          placeholder="—"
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
    </tr>
  );
}
