import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import {
  ENTITY_TYPES,
  ENTITY_TYPE_LABELS,
  GST_STATE_CODES,
  isValidGstin,
  panFromGstin,
  stateCodeFromGstin,
  todayInIst,
  financialYearOf,
  type EntityType,
} from '@vahi/contracts';
import { useState } from 'react';
import { useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import styles from './Onboarding.module.css';

/**
 * Getting a new account to the point where it can raise an invoice.
 *
 * PRD §6.3 specifies six steps — Business, GSTIN, Numbering, Import, Team,
 * Plan. Three are built here: the two that are genuinely required before the
 * first document, and a confirmation. The others are deliberately deferred
 * rather than stubbed: a wizard step that collects settings the product does
 * not read yet is a form that wastes the user's time and then lies about it.
 *
 * Everything asked for here is something the ledger actually needs.
 */

type Step = 'business' | 'gstin' | 'done';

export function Onboarding() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { context } = useSession();

  const [step, setStep] = useState<Step>('business');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [companyId, setCompanyId] = useState<string | null>(null);

  const [business, setBusiness] = useState({
    legalName: context?.organizationName ?? '',
    tradeName: '',
    entityType: 'private_limited' as EntityType,
    booksBeginOn: `${financialYearOf(todayInIst()).startYear}-04-01`,
  });

  const [gstin, setGstin] = useState('');
  const [skipGstin, setSkipGstin] = useState(false);

  const createCompany = useMutation({
    mutationFn: () =>
      api.post<{ companyId: string; financialYearId: string; accountCount: number }>('/companies', {
        legalName: business.legalName,
        tradeName: business.tradeName || undefined,
        entityType: business.entityType,
        booksBeginOn: business.booksBeginOn,
      }),
    onSuccess: async (result) => {
      setCompanyId(result.companyId);
      // The session's active company has changed server-side; the shell reads
      // it from context, so that has to be refetched before we move on.
      await queryClient.invalidateQueries({ queryKey: ['auth', 'context'] });
      setStep('gstin');
      setErrors({});
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  /**
   * The GSTIN is saved here rather than merely displayed. Showing a validated
   * number, accepting it, and then discarding it is worse than never asking:
   * the user believes their registration is on file, and finds out it is not
   * when their first invoice taxes the wrong way.
   */
  const saveGstin = useMutation({
    mutationFn: () =>
      api.post<{ id: string; gstin: string; stateCode: string; isPrimary: boolean }>(
        `/companies/${companyId}/gst-registrations`,
        { gstin },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth', 'context'] });
      setStep('done');
      setErrors({});
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  const finish = () => {
    void queryClient.invalidateQueries({ queryKey: ['auth', 'context'] });
    router.navigate({ to: '/app' as never });
  };

  const gstinValid = gstin.length === 15 && isValidGstin(gstin);

  return (
    <div data-context="site" className={styles.page}>
      <header className={styles.head}>
        <span className={styles.mark}>Vahi</span>
        <ol className={styles.steps} aria-label="Setup progress">
          <StepDot active={step === 'business'} done={step !== 'business'} label="Business" />
          <StepDot active={step === 'gstin'} done={step === 'done'} label="GSTIN" />
          <StepDot active={step === 'done'} done={false} label="Ready" />
        </ol>
      </header>

      <main className={styles.panel} data-enter>
        {step === 'business' && (
          <Surface role="panel" className={styles.card}>
            <h1 className={styles.title}>Tell us about the business</h1>
            <p className={styles.lead}>
              This becomes your first set of books. You can add more companies later.
            </p>

            <div className={styles.fields}>
              <Field
                label="Legal name"
                value={business.legalName}
                onChange={(e) => setBusiness({ ...business, legalName: e.target.value })}
                required
                autoFocus
                hint="Exactly as it appears on the GST certificate."
                errors={errors.legalName}
              />

              <Field
                label="Trade name"
                value={business.tradeName}
                onChange={(e) => setBusiness({ ...business, tradeName: e.target.value })}
                hint="What people actually call you. Shown in the app."
              />

              <SelectField
                label="Entity type"
                required
                value={business.entityType}
                onChange={(e) => setBusiness({ ...business, entityType: e.target.value as EntityType })}
                errors={errors.entityType}
              >
                {ENTITY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {ENTITY_TYPE_LABELS[type]}
                  </option>
                ))}
              </SelectField>

              <Field
                label="Books begin on"
                type="date"
                value={business.booksBeginOn}
                onChange={(e) => setBusiness({ ...business, booksBeginOn: e.target.value })}
                required
                hint={`Opens ${financialYearOf(business.booksBeginOn).label} and the two years after it.`}
                errors={errors.booksBeginOn}
              />
            </div>

            {createCompany.error instanceof ApiError && Object.keys(errors).length === 0 && (
              <p className={styles.error} role="alert">
                {createCompany.error.message}
              </p>
            )}

            <Button
              variant="primary"
              fullWidth
              loading={createCompany.isPending}
              disabled={business.legalName.trim().length < 2}
              onClick={() => createCompany.mutate()}
            >
              Create the books
            </Button>
          </Surface>
        )}

        {step === 'gstin' && (
          <Surface role="panel" className={styles.card}>
            <h1 className={styles.title}>Add your GSTIN</h1>
            <p className={styles.lead}>
              This decides whether a supply is CGST/SGST or IGST, so nothing can
              be taxed correctly without it.
            </p>

            <div className={styles.fields}>
              <Field
                label="GSTIN"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                maxLength={15}
                mono
                autoFocus
                placeholder="27AAPFU0939F1ZV"
                hint="15 characters. We check the check digit before saving."
                errors={
                  errors.gstin ??
                  (gstin.length === 15 && !gstinValid
                    ? ['That GSTIN fails its check digit — please re-read it from the certificate.']
                    : undefined)
                }
              />

              {/* Everything derivable from a GSTIN is derived, and shown, so the
                  user can confirm it rather than retype it. */}
              {gstinValid && (
                <dl className={styles.derived}>
                  <div>
                    <dt>State</dt>
                    <dd>
                      {stateCodeFromGstin(gstin)} ·{' '}
                      {GST_STATE_CODES[stateCodeFromGstin(gstin) ?? ''] ?? 'Unknown'}
                    </dd>
                  </div>
                  <div>
                    <dt>PAN</dt>
                    <dd>{panFromGstin(gstin)}</dd>
                  </div>
                </dl>
              )}
            </div>

            <div className={styles.actions}>
              <Button
                variant="primary"
                fullWidth
                disabled={!gstinValid}
                loading={saveGstin.isPending}
                onClick={() => saveGstin.mutate()}
              >
                Save and continue
              </Button>
              <button
                type="button"
                className={styles.skip}
                onClick={() => {
                  setSkipGstin(true);
                  setStep('done');
                }}
              >
                I am not registered for GST yet
              </button>

              {saveGstin.error instanceof ApiError && !errors.gstin && (
                <p className={styles.error} role="alert">
                  {saveGstin.error.message}
                </p>
              )}
            </div>
          </Surface>
        )}

        {step === 'done' && (
          <Surface role="panel" className={styles.card}>
            <div className={styles.tick} aria-hidden="true">
              <Icons.check size={22} />
            </div>

            <h1 className={styles.title}>Your books are open</h1>
            <p className={styles.lead}>
              A Schedule III chart of accounts is in place, {financialYearOf(business.booksBeginOn).label}{' '}
              and the two years after it are open, and invoice numbering starts at
              one.
              {skipGstin
                ? ' Add your GSTIN in Settings when you register — until then documents are issued as a bill of supply.'
                : ` Supplies from ${GST_STATE_CODES[stateCodeFromGstin(gstin) ?? ''] ?? 'your state'} will be taxed accordingly.`}
            </p>

            <ul className={styles.next}>
              <li>
                <strong>Add a customer</strong> — every party is also a ledger
                account, which is what makes their statement a single query.
              </li>
              <li>
                <strong>Raise an invoice</strong> — it will be numbered, taxed and
                posted to the ledger in one step.
              </li>
            </ul>

            <Button variant="primary" fullWidth onClick={finish}>
              Go to the dashboard
            </Button>
            {companyId && <p className={styles.tiny}>Company {companyId.slice(0, 8)}…</p>}
          </Surface>
        )}
      </main>
    </div>
  );
}

function StepDot({
  active,
  done,
  label,
}: {
  readonly active: boolean;
  readonly done: boolean;
  readonly label: string;
}) {
  return (
    <li className={styles.step} data-active={active || undefined} data-done={done || undefined}>
      <span className={styles.dot} aria-hidden="true">
        {done ? <Icons.check size={10} /> : null}
      </span>
      <span>{label}</span>
    </li>
  );
}
