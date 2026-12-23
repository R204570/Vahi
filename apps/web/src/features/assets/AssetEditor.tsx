import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { financialYearOf, todayInIst, type Money as MoneyValue } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { queryClient } from '../../lib/query.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Money } from '../../ui/primitives/Money.tsx';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import {
  formatDate,
  parseAmount,
  plain,
  type AccountOption,
  type AssetOptions,
} from './model.ts';
import styles from './Assets.module.css';

type Source = 'bill' | 'direct' | 'opening';

const SOURCES: ReadonlyArray<{ id: Source; label: string; hint: string }> = [
  { id: 'bill', label: 'On a supplier bill', hint: 'You recorded the bill here and booked it to a fixed asset.' },
  { id: 'direct', label: 'Paid straight away', hint: 'Cash, card or bank transfer, with no bill to record.' },
  { id: 'opening', label: 'Owned already', hint: 'You had it before these books began.' },
];

/**
 * Adding an asset.
 *
 * How it was bought comes first, because it decides whether anything posts: a
 * bill has already recorded the cost, the other two have not. The law's own life
 * and residual value are filled in, so for most things the form is a name, a
 * kind, a date and a price.
 */
export function AssetEditor() {
  const keys = useKeys();
  const router = useRouter();

  const [chosen, setChosen] = useState<Source | null>(null);
  const [form, setForm] = useState({
    lineId: '',
    accountId: '',
    category: '',
    name: '',
    identifier: '',
    acquiredOn: todayInIst(),
    putToUseOn: todayInIst(),
    cost: '',
    accumulated: '',
    taxValue: '',
    lifeYears: '',
    residualValue: '',
    method: 'slm',
  });
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const { data: options } = useQuery({
    queryKey: [...keys.scope, 'assets', 'options'],
    queryFn: () => api.get<AssetOptions>('/assets/options'),
  });
  const { data: accounts } = useQuery({
    queryKey: [...keys.scope, 'cash-accounts'],
    queryFn: () => api.get<{ items: AccountOption[] }>('/accounts', { kind: 'cash,bank' }),
  });

  // A bill already waiting is nearly always why someone opened this page.
  const source = chosen ?? (options?.billLines.length ? 'bill' : 'direct');
  const line = options?.billLines.find((l) => l.id === form.lineId);
  const categories = (options?.categories ?? []).filter(
    (c) => source !== 'bill' || !line || c.accountCode === line.accountCode,
  );
  const category = categories.find((c) => c.key === form.category);

  const cost = parseAmount(form.cost);
  const residual = form.residualValue
    ? parseAmount(form.residualValue)
    : cost.percent(category?.residualPercent ?? 0);
  const lifeYears = Number(form.lifeYears) || category?.lifeYears || 0;
  const yearly =
    category?.depreciates && form.method === 'slm' && lifeYears > 0
      ? cost.minus(residual).dividedBy(lifeYears).round(2)
      : null;
  // Bought earlier in the same tax year, it is an addition at cost.
  const needsTaxValue =
    source === 'opening' &&
    category?.depreciates &&
    options !== undefined &&
    form.putToUseOn < financialYearOf(options.booksBeginOn).startsOn;

  const save = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/assets', {
        name: form.name,
        identifier: form.identifier || null,
        category: form.category,
        acquiredOn: form.acquiredOn,
        putToUseOn: category?.depreciates ? form.putToUseOn || null : null,
        cost: form.cost,
        residualValue: form.residualValue || null,
        lifeYears: form.lifeYears ? Number(form.lifeYears) : null,
        method: form.method,
        source:
          source === 'bill'
            ? { kind: 'bill', lineId: form.lineId }
            : source === 'direct'
              ? { kind: 'direct', accountId: form.accountId }
              : {
                  kind: 'opening',
                  accumulated: form.accumulated || '0',
                  taxValue: needsTaxValue ? form.taxValue || null : null,
                },
      }),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: keys.scope });
      await router.navigate({ to: `/app/assets/${id}` as never });
    },
  });
  const errors = save.error instanceof ApiError ? save.error.fieldErrors : {};

  const ready =
    Boolean(category) &&
    form.name.trim() !== '' &&
    cost.isPositive() &&
    (source !== 'bill' || Boolean(line)) &&
    (source !== 'direct' || form.accountId !== '');

  return (
    <Surface role="page">
      <PageHeader
        title="Add an asset"
        subtitle="Something you will use for more than a year"
        actions={
          <>
            <Button onClick={() => router.history.back()}>Cancel</Button>
            <Button variant="primary" loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
              Add asset
            </Button>
          </>
        }
      />

      <div className={styles.layout}>
        <div className={styles.stack}>
          <Surface role="panel">
            <fieldset className={styles.choices}>
              <legend className="sr-only">How you got it</legend>
              {SOURCES.map((entry) => (
                <label key={entry.id} className={styles.choice}>
                  <input
                    type="radio"
                    name="source"
                    checked={source === entry.id}
                    onChange={() => {
                      setChosen(entry.id);
                      set({ lineId: '' });
                      save.reset();
                    }}
                  />
                  <strong>{entry.label}</strong>
                  <span>{entry.hint}</span>
                </label>
              ))}
            </fieldset>

            {source === 'bill' && options?.billLines.length === 0 && (
              <p className={styles.error}>
                No bill is waiting. Record the bill first and book its line to a fixed asset
                account, then come back here.
              </p>
            )}
          </Surface>

          <Surface role="panel">
            <div className={styles.fields}>
              {source === 'bill' && (
                <div className={styles.wide}>
                  <SelectField
                    label="Bill line"
                    required
                    value={form.lineId}
                    onChange={(e) => {
                      const picked = options?.billLines.find((l) => l.id === e.target.value);
                      const fits = options?.categories.filter((c) => c.accountCode === picked?.accountCode);
                      set({
                        lineId: e.target.value,
                        ...(picked && {
                          name: picked.description,
                          cost: plain(picked.remaining),
                          acquiredOn: picked.bill.date,
                          putToUseOn: picked.bill.date,
                          category: fits?.length === 1 ? fits[0]!.key : '',
                        }),
                      });
                    }}
                    hint="Bought several on one line? Add each one with its own share of the cost."
                    errors={errors.source}
                  >
                    <option value="">Choose what you bought…</option>
                    {options?.billLines.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.description} · ₹{plain(l.remaining)} · {l.bill.supplier ?? 'supplier'}{' '}
                        {l.bill.reference ?? ''}
                      </option>
                    ))}
                  </SelectField>
                </div>
              )}

              <Field
                label="Name"
                required
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                placeholder="Dell laptop, accounts desk"
                errors={errors.name}
              />
              <SelectField
                label="Kind"
                required
                value={form.category}
                onChange={(e) => set({ category: e.target.value, lifeYears: '', residualValue: '' })}
                hint={category?.examples}
                errors={errors.category}
              >
                <option value="">Choose a kind…</option>
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>{c.name}</option>
                ))}
              </SelectField>
              <Field
                label="Cost"
                required
                mono
                inputMode="decimal"
                placeholder="0.00"
                value={form.cost}
                onChange={(e) => set({ cost: e.target.value })}
                hint={source === 'direct' ? 'What you paid in all. Record a bill instead to claim its GST.' : undefined}
                errors={errors.cost}
              />
              {source === 'direct' && (
                <SelectField
                  label="Paid from"
                  required
                  value={form.accountId}
                  onChange={(e) => set({ accountId: e.target.value })}
                  errors={errors.source}
                >
                  <option value="">Choose an account…</option>
                  {accounts?.items.map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </SelectField>
              )}
              <Field
                label="Bought on"
                type="date"
                required
                disabled={source === 'bill'}
                value={form.acquiredOn}
                onChange={(e) => set({ acquiredOn: e.target.value, putToUseOn: e.target.value })}
                hint={
                  source === 'opening' && options
                    ? `Before ${formatDate(options.booksBeginOn)}, when these books began.`
                    : undefined
                }
                errors={errors.acquiredOn}
              />
              {category?.depreciates !== false && (
                <Field
                  label="In use from"
                  type="date"
                  required={source === 'opening'}
                  value={form.putToUseOn}
                  onChange={(e) => set({ putToUseOn: e.target.value })}
                  hint="Depreciation starts here. Clear it if it is not in use yet."
                  errors={errors.putToUseOn}
                />
              )}
              <Field
                label="Serial or registration no."
                value={form.identifier}
                onChange={(e) => set({ identifier: e.target.value })}
                errors={errors.identifier}
              />
              {source === 'opening' && category?.depreciates !== false && (
                <Field
                  label="Depreciation already charged"
                  mono
                  inputMode="decimal"
                  placeholder="0.00"
                  value={form.accumulated}
                  onChange={(e) => set({ accumulated: e.target.value })}
                  hint="In total, from your last balance sheet before these books."
                  errors={errors['source.accumulated']}
                />
              )}
              {needsTaxValue && (
                <Field
                  label="Value for income tax"
                  mono
                  required
                  inputMode="decimal"
                  placeholder="0.00"
                  value={form.taxValue}
                  onChange={(e) => set({ taxValue: e.target.value })}
                  hint="Its closing written down value in your last return. Your CA has it."
                  errors={errors['source.taxValue']}
                />
              )}
            </div>
          </Surface>

          {category?.depreciates && (
            <Surface role="panel">
              <h2 className={styles.title}>How it is written off</h2>
              <p className={styles.lead}>
                Filled in from the Companies Act. Change it only if you have a reason to, and tell
                your CA why.
              </p>
              <div className={styles.fields}>
                <Field
                  label="Useful life, in years"
                  mono
                  inputMode="numeric"
                  required={category.lifeYears === null}
                  value={form.lifeYears}
                  onChange={(e) => set({ lifeYears: e.target.value.replace(/\D/g, '') })}
                  placeholder={category.lifeYears ? String(category.lifeYears) : ''}
                  hint={
                    category.lifeYears
                      ? `The law's figure is ${category.lifeYears}.`
                      : 'The law sets none for this. How long will you use it?'
                  }
                  errors={errors.lifeYears}
                />
                <Field
                  label="Worth at the end"
                  mono
                  inputMode="decimal"
                  value={form.residualValue}
                  onChange={(e) => set({ residualValue: e.target.value })}
                  placeholder={plain(residual.round(2).toString())}
                  hint={category.residualPercent ? `Usually ${category.residualPercent}% of the cost.` : 'Usually nothing.'}
                  errors={errors.residualValue}
                />
                <SelectField
                  label="Method"
                  value={form.method}
                  onChange={(e) => set({ method: e.target.value })}
                  hint={
                    form.method === 'slm'
                      ? 'The same amount every year.'
                      : 'More at first, less each year.'
                  }
                  errors={errors.method}
                >
                  <option value="slm">Equal amounts (straight line)</option>
                  <option value="wdv">Reducing balance (written down value)</option>
                </SelectField>
              </div>
            </Surface>
          )}

          {save.error && !Object.keys(errors).length && (
            <p className={styles.error} role="alert">{save.error.message}</p>
          )}
        </div>

        <aside className={styles.side}>
          <Surface role="insight">
            {category === undefined ? (
              <p className={styles.note}>
                Choose a kind to see how long the law spreads its cost over, and at what rate income
                tax allows it.
              </p>
            ) : category.depreciates ? (
              <dl className={styles.facts}>
                <div><dt>Spread over</dt><dd>{lifeYears ? `${lifeYears} years` : '—'}</dd></div>
                {yearly && (
                  <div><dt>Each full year, about</dt><dd><Money value={yearly.toString()} /></dd></div>
                )}
                <div><dt>Income-tax rate</dt><dd>{category.taxRate}%</dd></div>
              </dl>
            ) : (
              <p className={styles.note}>Land is not depreciated. It stays in the books at cost.</p>
            )}
          </Surface>
          <Surface role="insight">
            <p className={styles.note}>{posting(source, cost, parseAmount(form.accumulated))}</p>
          </Surface>
        </aside>
      </div>
    </Surface>
  );
}

function posting(source: Source, cost: MoneyValue, accumulated: MoneyValue): React.ReactNode {
  if (source === 'bill') return 'The bill already put this in your books, so nothing is posted twice.';
  if (source === 'direct') return 'This records the asset, and the money leaving the account you choose.';
  return (
    <>
      Brings it in at the value it had when these books began,{' '}
      <Money value={cost.minus(accumulated).toString()} />, as capital you put into the business.
    </>
  );
}
