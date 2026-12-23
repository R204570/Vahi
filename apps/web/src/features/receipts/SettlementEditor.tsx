import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import { Money as MoneyValue, todayInIst } from '@vahi/contracts';
import { useEffect, useMemo, useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { queryClient } from '../../lib/query.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { DIRECTIONS, type SettlementKind } from './directions.ts';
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

/** What the server accepts as an amount. */
const AMOUNT = /^\d+(\.\d{1,4})?$/;

/** Half-typed input counts as nothing, so the page survives every keystroke. */
const parse = (value: string | undefined): MoneyValue =>
  value && AMOUNT.test(value) ? MoneyValue.of(value) : MoneyValue.zero();

/** 5000.0000 is how the server stores it, not how anyone types it. */
const plain = (value: string): string => value.replace(/\.0+$|(\.\d*?)0+$/, '$1');

export const ReceiptEditor = () => <SettlementEditor kind="receipt" />;
export const PaymentEditor = () => <SettlementEditor kind="payment" />;

/**
 * Recording money moving, in either direction.
 *
 * The screen is built around one decision — which documents this clears — and
 * it makes the common case free: entering an amount applies it oldest-first,
 * which is how money is actually applied and how ageing stays truthful. The
 * user can override any line.
 *
 * Applying nothing is allowed. Money arrives before anyone knows what it is for,
 * and forcing an allocation would mean inventing one.
 *
 * Opened from a bill (`?party=…&bill=…`), it starts with that bill's balance
 * and puts it first: the user has already said which one they are paying.
 */
function SettlementEditor({ kind }: { readonly kind: SettlementKind }) {
  const copy = DIRECTIONS[kind];
  const from = useSearch({ strict: false }) as { party?: string; bill?: string };
  const keys = useKeys();
  const router = useRouter();
  const { context } = useSession();
  const companyId = context?.activeCompanyId ?? null;

  const [partyId, setPartyId] = useState(from.party ?? '');
  const [bankAccountId, setBankAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [voucherDate, setVoucherDate] = useState(todayInIst());
  const [reference, setReference] = useState('');
  const [applied, setApplied] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const { data: parties } = useQuery({
    queryKey: keys.parties({ role: copy.partyRole }),
    queryFn: () => api.get<{ items: PartyOption[] }>('/parties', { role: copy.partyRole, limit: 200 }),
    enabled: Boolean(companyId),
  });

  const { data: accounts } = useQuery({
    queryKey: [...keys.scope, 'cash-accounts'],
    queryFn: () => api.get<{ items: AccountOption[] }>('/accounts', { kind: 'cash,bank' }),
    enabled: Boolean(companyId),
  });

  const { data: outstanding } = useQuery({
    queryKey: [...keys.scope, 'outstanding', kind, partyId],
    queryFn: () =>
      api.get<{ documents: OutstandingDoc[]; totalOutstanding: string }>(
        `/receipts/outstanding/${partyId}`,
        { kind },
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

  // Seeds the amount once the bill's balance is known, and never again: after
  // that the figure belongs to the user.
  const chosenBalance = outstanding?.documents.find((d) => d.id === from.bill)?.outstanding;
  useEffect(() => {
    if (chosenBalance) setAmount((current) => current || plain(chosenBalance));
  }, [chosenBalance]);

  /**
   * Oldest first. Not a preference — applying June before April produces an
   * ageing profile that does not match the cash, and the difference is only
   * noticed at the quarter end.
   *
   * The one exception is a bill the user came here to pay.
   */
  useEffect(() => {
    if (!outstanding?.documents.length || !amount) {
      setApplied({});
      return;
    }

    let remaining = parse(amount);
    const next: Record<string, string> = {};

    const ordered = [
      ...outstanding.documents.filter((d) => d.id === from.bill),
      ...outstanding.documents.filter((d) => d.id !== from.bill),
    ];

    for (const doc of ordered) {
      if (!remaining.isPositive()) break;
      const due = MoneyValue.of(doc.outstanding);
      const take = remaining.lessThan(due) ? remaining : due;
      next[doc.id] = plain(take.toString());
      remaining = remaining.minus(take);
    }
    setApplied(next);
  }, [outstanding, amount, from.bill]);

  const totalApplied = useMemo(
    () => MoneyValue.sum(Object.values(applied).map(parse)),
    [applied],
  );
  const unapplied = parse(amount).minus(totalApplied);
  const badLine = Object.values(applied).some((value) => value && !AMOUNT.test(value));

  const post = useMutation({
    mutationFn: () =>
      api.post<{ number: string; allocated: string; unapplied: string }>('/receipts', {
        kind,
        financialYearId: financialYear?.id,
        voucherDate,
        partyId,
        bankAccountId,
        amount,
        reference: reference || null,
        allocations: Object.entries(applied)
          .filter(([, value]) => parse(value).isPositive())
          .map(([voucherId, value]) => ({ voucherId, amount: value })),
      }),
    onSuccess: async () => {
      // Money moves the bill, the statement and the reports all at once.
      await queryClient.invalidateQueries({ queryKey: keys.scope });
      await router.navigate({ to: copy.path as never });
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  const problems: string[] = [];
  if (!partyId) problems.push(copy.chooseParty);
  if (!bankAccountId) problems.push(copy.chooseAccount);
  if (!parse(amount).isPositive()) problems.push('Enter an amount greater than zero, like 1500.50.');
  if (badLine) problems.push('One of the applied amounts is not a valid figure.');
  if (unapplied.isNegative()) problems.push(`You have applied more than the ${kind} is worth.`);
  if (!financialYear) problems.push('That date falls outside any open financial year.');

  return (
    <Surface role="page">
      <PageHeader
        title={copy.newTitle}
        subtitle={copy.newSubtitle}
        actions={
          <>
            <Button onClick={() => router.history.back()}>Cancel</Button>
            <Button
              variant="primary"
              loading={post.isPending}
              disabled={problems.length > 0}
              onClick={() => post.mutate()}
            >
              {copy.post}
            </Button>
          </>
        }
      />

      <div className={styles.layout}>
        <div className={styles.main}>
          <Surface role="panel">
            <div className={styles.header}>
              <SelectField
                label={copy.partyLabel}
                required
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                errors={errors.partyId}
              >
                <option value="">{copy.partyPlaceholder}</option>
                {parties?.items.map((party) => (
                  <option key={party.id} value={party.id}>
                    {party.name}
                  </option>
                ))}
              </SelectField>

              <SelectField
                label={copy.accountLabel}
                required
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                hint={copy.accountHint}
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
                hint={copy.referenceHint}
              />
            </div>
          </Surface>

          {partyId && (
            <Surface role="table-card">
              <Surface role="toolbar">
                <span className={styles.toolbarLabel}>
                  {copy.outstandingLabel}
                </span>
              </Surface>

              {outstanding?.documents.length === 0 ? (
                <div className={styles.settled}>
                  <p>{copy.nothingOutstanding}</p>
                  <p className={styles.settledHint}>
                    The {kind} will be recorded on account and can be applied later.
                  </p>
                </div>
              ) : (
                <table className={styles.docs} data-stack role="table">
                  <caption className="sr-only">Outstanding documents</caption>
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader" scope="col">Document</th>
                      <th role="columnheader" scope="col">Date</th>
                      <th role="columnheader" scope="col">Due</th>
                      <th role="columnheader" scope="col" className={styles.num}>Outstanding</th>
                      <th role="columnheader" scope="col" className={styles.num}>Apply</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {outstanding?.documents.map((doc) => (
                      <tr role="row" key={doc.id}>
                        <td role="cell" data-slot="title" data-numeric>{doc.number ?? '—'}</td>
                        <td role="cell" data-slot="subtitle" data-numeric>{doc.voucherDate}</td>
                        <td role="cell" data-slot="note" data-label={doc.overdueDays > 0 ? undefined : 'Due'}>
                          {doc.overdueDays > 0 ? (
                            <span className={styles.overdue}>{doc.overdueDays}d overdue</span>
                          ) : (
                            <span data-muted>{doc.dueDate ?? '—'}</span>
                          )}
                        </td>
                        <td role="cell" data-slot="aside" className={styles.num}>
                          <Money value={doc.outstanding} showCurrency={false} />
                        </td>
                        <td role="cell" data-label="Apply" className={`${styles.num} ${styles.applyCell}`}>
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
            <h2 className={styles.summaryTitle}>This {kind}</h2>

            <div className={styles.row}>
              <span>{copy.moved}</span>
              <Money value={parse(amount).toString()} showCurrency={false} />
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
                ? copy.onAccountNote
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
