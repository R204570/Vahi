import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GST_STATE_CODES, isValidGstin, panFromGstin, stateCodeFromGstin } from '@vahi/contracts';
import { useEffect, useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { Badge } from '../../ui/primitives/Badge.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field, SelectField } from '../../ui/primitives/Field.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import styles from './Settings.module.css';

interface CompanyDetail {
  id: string;
  legalName: string;
  tradeName: string | null;
  industry: string | null;
  valuationMethod: string;
  roundingPolicy: string;
  gstRegistrations: Array<{
    id: string;
    gstin: string;
    stateCode: string;
    registrationType: string;
    filingFrequency: string;
    isPrimary: boolean;
  }>;
}

export function CompanySettings() {
  const keys = useKeys();
  const queryClient = useQueryClient();
  const { context } = useSession();
  const companyId = context?.activeCompanyId ?? null;

  const { data: company } = useQuery({
    queryKey: keys.company(companyId ?? ''),
    queryFn: () => api.get<CompanyDetail>(`/companies/${companyId}`),
    enabled: Boolean(companyId),
  });

  const [form, setForm] = useState({
    legalName: '',
    tradeName: '',
    industry: '',
    valuationMethod: 'weighted_average',
    roundingPolicy: 'nearest_1',
  });
  const [saved, setSaved] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!company) return;
    setForm({
      legalName: company.legalName,
      tradeName: company.tradeName ?? '',
      industry: company.industry ?? '',
      valuationMethod: company.valuationMethod,
      roundingPolicy: company.roundingPolicy,
    });
  }, [company]);

  const save = useMutation({
    mutationFn: () =>
      api.patch<CompanyDetail>(`/companies/${companyId}`, {
        legalName: form.legalName,
        tradeName: form.tradeName || null,
        industry: form.industry || null,
        valuationMethod: form.valuationMethod,
        roundingPolicy: form.roundingPolicy,
      }),
    onSuccess: async () => {
      setSaved(true);
      // The company switcher and every page header read from context.
      await queryClient.invalidateQueries({ queryKey: ['auth', 'context'] });
      await queryClient.invalidateQueries({ queryKey: keys.company(companyId ?? '') });
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  return (
    <div className={styles.sections} data-enter>
      <Surface role="panel" className={styles.section}>
        <h2 className={styles.sectionTitle}>Company</h2>

        <div className={styles.fields}>
          <Field
            label="Legal name"
            value={form.legalName}
            onChange={(e) => { setForm({ ...form, legalName: e.target.value }); setSaved(false); }}
            hint="As it appears on the GST certificate. Printed on every invoice."
            errors={errors.legalName}
          />
          <Field
            label="Trade name"
            value={form.tradeName}
            onChange={(e) => { setForm({ ...form, tradeName: e.target.value }); setSaved(false); }}
            hint="What people call you. Shown in the app and on documents."
          />
          <Field
            label="Industry"
            value={form.industry}
            onChange={(e) => { setForm({ ...form, industry: e.target.value }); setSaved(false); }}
          />

          <SelectField
            label="Rounding"
            value={form.roundingPolicy}
            onChange={(e) => { setForm({ ...form, roundingPolicy: e.target.value }); setSaved(false); }}
            hint="Applied to the document total, with the difference posted to Round Off."
          >
            <option value="nearest_1">Nearest rupee</option>
            <option value="nearest_5p">Nearest 5 paise</option>
            <option value="none">No rounding</option>
          </SelectField>

          <SelectField
            label="Stock valuation"
            value={form.valuationMethod}
            onChange={(e) => { setForm({ ...form, valuationMethod: e.target.value }); setSaved(false); }}
            hint="Decides what stock on hand is worth."
          >
            <option value="weighted_average">Weighted average</option>
            <option value="fifo">First in, first out</option>
          </SelectField>
        </div>

        {/* These two change what figures *mean*, not merely how they look — so
            they are flagged rather than saved quietly alongside a trade name. */}
        {company &&
          (form.roundingPolicy !== company.roundingPolicy ||
            form.valuationMethod !== company.valuationMethod) && (
            <p className={styles.caution}>
              Rounding and valuation affect how documents are totalled and what
              stock is worth. Changing them does not restate anything already
              posted — past documents keep the figures they were issued with.
            </p>
          )}

        {saved && <p className={styles.success}>Saved.</p>}
        {save.error instanceof ApiError && Object.keys(errors).length === 0 && (
          <p className={styles.error} role="alert">{save.error.message}</p>
        )}

        <Button
          variant="primary"
          loading={save.isPending}
          disabled={form.legalName.trim().length < 2}
          onClick={() => save.mutate()}
        >
          Save changes
        </Button>
      </Surface>

      <GstRegistrations companyId={companyId} registrations={company?.gstRegistrations ?? []} />
    </div>
  );
}

/* ------------------------------------------------------------------------- */

function GstRegistrations({
  companyId,
  registrations,
}: {
  readonly companyId: string | null;
  readonly registrations: CompanyDetail['gstRegistrations'];
}) {
  const queryClient = useQueryClient();
  const keys = useKeys();
  const [gstin, setGstin] = useState('');
  const [adding, setAdding] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const add = useMutation({
    mutationFn: () => api.post(`/companies/${companyId}/gst-registrations`, { gstin }),
    onSuccess: async () => {
      setGstin('');
      setAdding(false);
      setErrors({});
      await queryClient.invalidateQueries({ queryKey: keys.company(companyId ?? '') });
      await queryClient.invalidateQueries({ queryKey: ['auth', 'context'] });
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  const setFiling = useMutation({
    mutationFn: ({ id, filingFrequency }: { id: string; filingFrequency: string }) =>
      api.patch(`/companies/${companyId}/gst-registrations/${id}`, { filingFrequency }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.company(companyId ?? '') });
      await queryClient.invalidateQueries({ queryKey: keys.scope });
    },
  });

  const valid = gstin.length === 15 && isValidGstin(gstin);

  return (
    <Surface role="panel" className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>GST registrations</h2>
        {!adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            Add a GSTIN
          </Button>
        )}
      </div>

      <p className={styles.lead}>
        A registration per state you supply from. The primary one decides whether
        a supply is CGST/SGST or IGST.
      </p>

      <ul className={styles.registrations}>
        {registrations.map((registration) => (
          <li key={registration.id}>
            <span className={styles.gstin}>{registration.gstin}</span>
            <span className={styles.regMeta}>
              {registration.stateCode} · {GST_STATE_CODES[registration.stateCode] ?? 'Unknown'} ·{' '}
              {registration.registrationType}
            </span>
            {registration.isPrimary && <Badge tone="pos">Primary</Badge>}
            <SelectField
              label="Returns filed"
              value={registration.filingFrequency}
              disabled={setFiling.isPending}
              onChange={(e) => setFiling.mutate({ id: registration.id, filingFrequency: e.target.value })}
            >
              <option value="monthly">Every month</option>
              <option value="qrmp">Every quarter (QRMP)</option>
            </SelectField>
          </li>
        ))}
        {registrations.length === 0 && (
          <li className={styles.regMeta}>
            None yet — documents will be issued as a bill of supply until one is added.
          </li>
        )}
      </ul>

      {setFiling.error && <p className={styles.regMeta} role="alert">{setFiling.error.message}</p>}

      {adding && (
        <div className={styles.fields}>
          <Field
            label="GSTIN"
            value={gstin}
            onChange={(e) => setGstin(e.target.value.toUpperCase())}
            maxLength={15}
            mono
            autoFocus
            placeholder="27AAPFU0939F1ZV"
            hint="We check the check digit before saving."
            errors={
              errors.gstin ??
              (gstin.length === 15 && !valid
                ? ['That GSTIN fails its check digit — please re-read it from the certificate.']
                : undefined)
            }
          />

          {/* Shown back so a transposed character is visible as the wrong state
              name, which is far easier to spot than a wrong digit. */}
          {valid && (
            <dl className={styles.derived}>
              <div>
                <dt>State</dt>
                <dd>{GST_STATE_CODES[stateCodeFromGstin(gstin) ?? ''] ?? 'Unknown'}</dd>
              </div>
              <div>
                <dt>PAN</dt>
                <dd>{panFromGstin(gstin)}</dd>
              </div>
            </dl>
          )}

          <div className={styles.actions}>
            <Button onClick={() => { setAdding(false); setGstin(''); setErrors({}); }}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!valid} loading={add.isPending} onClick={() => add.mutate()}>
              Add registration
            </Button>
          </div>
        </div>
      )}
    </Surface>
  );
}
