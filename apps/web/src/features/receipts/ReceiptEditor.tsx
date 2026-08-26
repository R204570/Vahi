import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Money as MoneyValue, todayInIst } from '@vahi/contracts';
import { useEffect, useMemo, useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import styles from './Receipts.module.css';

interface PartyOption {
  id: string;
  name: string;
  gstin: string | null;
}

interface AccountOption {
  id: string;
  code: string;
  name: string;
}

interface OutstandingDoc {
  id: string;
  number: string | null;
  voucherDate: string;
  dueDate: string | null;
  grandTotal: string;
  outstanding: string;
  overdueDays: number;
}

/**
 * Recording money received.
 *
 * The screen is built around one decision — which invoices this clears — and
 * it makes the common case free: entering an amount applies it oldest-first,
 * which is how money is actually applied and how ageing stays truthful. The
 * user can override any line.
 *
 * Applying nothing is allowed. Money arrives before anyone knows what it is for,
 * and forcing an allocation would mean inventing one.
 */
export function ReceiptEditor() {
  const keys = useKeys();
  const router = useRouter();
  const { context } = useSession();
  const companyId = context?.activeCompanyId ?? null;

  const [partyId, setPartyId] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [voucherDate, setVoucherDate] = useState(todayInIst());
  const [reference, setReference] = useState('');
  const [applied, setApplied] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const { data: parties } = useQuery({
    queryKey: keys.parties({ role: 'customer' }),
    queryFn: () => api.get<{ items: PartyOption[] }>('/parties', { role: 'customer', limit: 200 }),
    enabled: Boolean(companyId),
  });

  const { data: accounts } = useQuery({
    queryKey: [...keys.scope, 'cash-accounts'],
    queryFn: () => api.get<{ items: AccountOption[] }>('/accounts', { kind: 'cash,bank' }),
    enabled: Boolean(companyId),
  });

  const { data: outstanding } = useQuery({
    queryKey: [...keys.scope, 'outstanding', partyId],
    queryFn: () =>
      api.get<{ documents: OutstandingDoc[]; totalOutstanding: string }>(
        `/receipts/outstanding/${partyId}`,
      ),
    enabled: Boolean(partyId),
  });

  const { data: company } = useQuery({
    queryKey: keys.company(companyId ?? ''),
    queryFn: () =>
      api.get<{ financialYears: Array<{ id: string; startsOn: string; endsOn: string }> }>(
        `/companies/${companyId}`,
      ),
    enabled: Boolean(companyId),
  });

  const financialYear = company?.financialYears.find(
    (fy) => voucherDate >= fy.startsOn.slice(0, 10) && voucherDate <= fy.endsOn.slice(0, 10),
  );

  /**
   * Oldest first. Not a preference — applying June before April produces an
   * ageing profile that does not match the cash, and the difference is only
   * noticed at the quarter end.
   */
  useEffect(() => {
    if (!outstanding?.documents.length || !amount) {
      setApplied({});
      return;
    }

    let remaining = MoneyValue.of(amount || '0');
    const next: Record<string, string> = {};

    for (const doc of outstanding.documents) {
      if (!remaining.isPositive()) break;
      const due = MoneyValue.of(doc.outstanding);
      const take = remaining.lessThan(due) ? remaining : due;
      next[doc.id] = take.toString();
      remaining = remaining.minus(take);
    }
    setApplied(next);
  }, [outstanding, amount]);

  const totalApplied = useMemo(
    () => MoneyValue.sum(Object.values(applied).map((v) => MoneyValue.of(v || '0'))),
    [applied],
  );
  const unapplied = amount ? MoneyValue.of(amount).minus(totalApplied) : MoneyValue.zero();

  const post = useMutation({
    mutationFn: () =>
      api.post<{ number: string; allocated: string; unapplied: string }>('/receipts', {
        kind: 'receipt',
        financialYearId: financialYear?.id,
        voucherDate,
        partyId,
        bankAccountId,
        amount,
        reference: reference || null,
        allocations: Object.entries(applied)
          .filter(([, value]) => Number(value) > 0)
          .map(([voucherId, value]) => ({ voucherId, amount: value })),
      }),
    onSuccess: () => router.navigate({ to: '/app/receipts' as never }),
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  const problems: string[] = [];
  if (!partyId) problems.push('Choose the customer this money came from.');
  if (!bankAccountId) problems.push('Choose the account the money went into.');
  if (!amount || Number(amount) <= 0) problems.push('Enter an amount greater than zero.');
  if (unapplied.isNegative()) problems.push('You have applied more than the receipt is worth.');
  if (!financialYear) problems.push('That date falls outside any open financial year.');

  return (
    <Surface role="page">
      <PageHeader
        title="Record a receipt"
        subtitle="Money in, and the invoices it clears"
        actions={
          <>
            <Button onClick={() => router.history.back()}>Cancel</Button>
            <Button
              variant="primary"
              loading={post.isPending}
              disabled={problems.length > 0}
              onClick={() => post.mutate()}
            >
              Post receipt
            </Button>
          </>
        }
      />

      <div className={styles.layout}>
        <div className={styles.main}>
          <Surface role="panel">
            <div className={styles.header}>
              <SelectField
                label="Received from"
                required
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                errors={errors.partyId}
              >
                <option value="">Choose a customer…</option>
                {parties?.items.map((party) => (
                  <option key={party.id} value={party.id}>
                    {party.name}
                  </option>
                ))}
              </SelectField>

              <SelectField
                label="Into"
                required
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                hint="The bank or cash account the money reached."
                errors={errors.bankAccountId}
              >
                <option value="">Choose an account…</option>
                {accounts?.items.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.code} · {account.name}
                  </option>
                ))}
              </SelectField>

              <Field
                label="Amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                mono
                required
                placeholder="0.00"
                errors={errors.amount}
              />

              <Field
                label="Date"
                type="date"
                value={voucherDate}
                onChange={(e) => setVoucherDate(e.target.value)}
                required
              />

              <Field
                label="Reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                hint="Cheque number, UTR, or however it arrived."
              />
            </div>
          </Surface>

          {partyId && (
            <Surface role="table-card">
              <Surface role="toolbar">
                <span className={styles.toolbarLabel}>
                  Outstanding · applied oldest first
                </span>
              </Surface>

              {outstanding?.documents.length === 0 ? (
                <div className={styles.settled}>
                  <p>Nothing outstanding for this customer.</p>
                  <p className={styles.settledHint}>
                    The receipt will be recorded on account and can be applied later.
                  </p>
                </div>
              ) : (
                <table className={styles.docs}>
                  <caption className="sr-only">Outstanding documents</caption>
                  <thead>
                    <tr>
                      <th scope="col">Document</th>
                      <th scope="col">Date</th>
                      <th scope="col">Due</th>
                      <th scope="col" className={styles.num}>Outstanding</th>
                      <th scope="col" className={styles.num}>Apply</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outstanding?.documents.map((doc) => (
                      <tr key={doc.id}>
                        <td data-numeric>{doc.number ?? '—'}</td>
                        <td data-numeric>{doc.voucherDate}</td>
                        <td>
                          {doc.overdueDays > 0 ? (
                            <span className={styles.overdue}>{doc.overdueDays}d overdue</span>
                          ) : (
                            <span data-muted>{doc.dueDate ?? '—'}</span>
                          )}
                        </td>
                        <td className={styles.num}>
                          <Money value={doc.outstanding} showCurrency={false} />
                        </td>
                        <td className={styles.num}>
                          <input
                            className={styles.apply}
                            value={applied[doc.id] ?? ''}
                            onChange={(e) =>
                              setApplied({ ...applied, [doc.id]: e.target.value })
                            }
                            inputMode="decimal"
                            placeholder="0.00"
                            aria-label={`Amount to apply to ${doc.number ?? 'this document'}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Surface>
          )}
        </div>

        <aside className={styles.side}>
          <Surface role="panel" className={styles.summary}>
            <h2 className={styles.summaryTitle}>This receipt</h2>

            <div className={styles.row}>
              <span>Received</span>
              <Money value={amount || '0'} showCurrency={false} />
            </div>
            <div className={styles.row}>
              <span>Applied</span>
              <Money value={totalApplied.toString()} showCurrency={false} />
            </div>

            <div className={styles.onAccount} data-negative={unapplied.isNegative() || undefined}>
              <span>{unapplied.isNegative() ? 'Over-applied' : 'On account'}</span>
              <Money value={unapplied.abs().toString()} size="display" />
            </div>

            <p className={styles.note}>
              {unapplied.isPositive()
                ? 'Money on account is received and not yet attributed to an invoice. It can be applied at any time without touching the ledger.'
                : 'Every rupee is attributed to a document.'}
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
