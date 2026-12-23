import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { changePasswordSchema } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field } from '../../ui/primitives/Field.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { LengthMeter } from '../auth/ResetPassword.tsx';
import { fieldErrors } from '../auth/helpers.ts';
import { shortUserAgent } from './device-label.ts';
import styles from './Settings.module.css';

interface Device {
  id: string;
  deviceLabel: string | null;
  ip: string | null;
  issuedAt: string;
  trustedUntil: string | null;
}

/**
 * Security.
 *
 * Everything here already existed as an endpoint and could not be reached: a
 * user could not turn on their own second factor, see where they were signed
 * in, or change their password. Controls that exist and cannot be used are
 * worse than absent ones, because the security page claims them.
 */
export function SecuritySettings() {
  const keys = useKeys();
  const queryClient = useQueryClient();
  const { context } = useSession();

  return (
    <div className={styles.sections} data-enter>
      <TwoFactor enabled={context?.user.mfaEnabled ?? false} onChange={() => queryClient.invalidateQueries({ queryKey: ['auth', 'context'] })} />
      <ChangePassword />
      <Devices keys={keys} />
    </div>
  );
}

/* ------------------------------------------------------------------------- */

function TwoFactor({
  enabled,
  onChange,
}: {
  readonly enabled: boolean;
  readonly onChange: () => void;
}) {
  const [secret, setSecret] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const begin = useMutation({
    mutationFn: () => api.post<{ secret: string; uri: string }>('/auth/mfa/begin', {}),
    onSuccess: setSecret,
  });

  const confirm = useMutation({
    mutationFn: () => api.post<{ backupCodes: string[] }>('/auth/mfa/confirm', { totp: code }),
    onSuccess: (result) => {
      setBackupCodes(result.backupCodes);
      setSecret(null);
      setCode('');
      onChange();
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  // Shown exactly once (SEC-1.4). After this render they exist only as hashes.
  if (backupCodes) {
    return (
      <Surface role="panel" className={styles.section}>
        <h2 className={styles.sectionTitle}>Two-factor authentication is on</h2>
        <p className={styles.lead}>
          Save these backup codes somewhere safe. Each works once, and this is the
          only time they can be read — we keep only their hashes.
        </p>
        <ul className={styles.codes}>
          {backupCodes.map((backupCode) => (
            <li key={backupCode}>{backupCode}</li>
          ))}
        </ul>
        <Button onClick={() => setBackupCodes(null)}>I have saved them</Button>
      </Surface>
    );
  }

  if (enabled) {
    return (
      <Surface role="panel" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>Two-factor authentication</h2>
          <span className={styles.on}>
            <Icons.check size={13} /> On
          </span>
        </div>
        <p className={styles.lead}>
          Sign-in asks for a code from your authenticator app. Your recovery codes
          were shown when you turned this on.
        </p>
      </Surface>
    );
  }

  return (
    <Surface role="panel" className={styles.section}>
      <h2 className={styles.sectionTitle}>Two-factor authentication</h2>
      <p className={styles.lead}>
        A password alone protects your books with something that can be guessed,
        phished or reused. A second factor means a stolen password is not enough.
      </p>

      {!secret ? (
        <Button variant="primary" loading={begin.isPending} onClick={() => begin.mutate()}>
          Set up two-factor
        </Button>
      ) : (
        <div className={styles.enrol}>
          <ol className={styles.steps}>
            <li>Open your authenticator app and add an account.</li>
            <li>
              Enter this key:
              {/* The key rather than a QR code: rendering one needs a library,
                  and every authenticator accepts manual entry. */}
              <code className={styles.secret}>{secret.secret}</code>
            </li>
            <li>Type the six-digit code it shows.</li>
          </ol>

          <Field
            label="Code from your app"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            maxLength={6}
            mono
            autoFocus
            errors={errors.totp}
          />

          <div className={styles.actions}>
            <Button onClick={() => setSecret(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={confirm.isPending}
              disabled={code.length !== 6}
              onClick={() => confirm.mutate()}
            >
              Turn on
            </Button>
          </div>
        </div>
      )}
    </Surface>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [done, setDone] = useState(false);

  const change = useMutation({
    mutationFn: () => {
      const parsed = changePasswordSchema.safeParse({
        currentPassword: current,
        newPassword: next,
      });
      if (!parsed.success) {
        throw new ApiError(
          { type: 'validation', title: 'Check these fields', status: 422, errors: fieldErrors(parsed.error.issues) },
          422,
        );
      }
      return api.post<void>('/auth/password', parsed.data);
    },
    onSuccess: () => {
      setDone(true);
      setCurrent('');
      setNext('');
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  return (
    <Surface role="panel" className={styles.section}>
      <h2 className={styles.sectionTitle}>Password</h2>
      <p className={styles.lead}>
        Changing it signs out every other session — this one stays.
      </p>

      <div className={styles.fields}>
        <Field
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          errors={errors.currentPassword}
        />
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          errors={errors.newPassword}
        />
        <LengthMeter value={next} />
      </div>

      {done && <p className={styles.success}>Password changed. Other sessions have been signed out.</p>}

      {change.error instanceof ApiError && Object.keys(errors).length === 0 && (
        <p className={styles.error} role="alert">
          {change.error.message}
        </p>
      )}

      <Button
        variant="primary"
        loading={change.isPending}
        disabled={!current || next.length < 12}
        onClick={() => change.mutate()}
      >
        Change password
      </Button>
    </Surface>
  );
}

function Devices({ keys }: { readonly keys: { scope: readonly unknown[] } }) {
  const { data } = useQuery({
    queryKey: [...keys.scope, 'devices'],
    queryFn: () => api.get<Device[]>('/auth/devices'),
  });

  return (
    <Surface role="panel" className={styles.section}>
      <h2 className={styles.sectionTitle}>Where you are signed in</h2>
      <p className={styles.lead}>
        Every live session on your account. A device you do not recognise is a
        reason to change your password immediately.
      </p>

      <ul className={styles.devices}>
        {(data ?? []).map((device) => (
          <li key={device.id}>
            <span className={styles.deviceLabel}>
              {shortUserAgent(device.deviceLabel)}
            </span>
            <span className={styles.deviceMeta}>
              {device.ip ?? 'unknown address'} · since {formatDate(device.issuedAt)}
              {device.trustedUntil ? ' · trusted' : ''}
            </span>
          </li>
        ))}
        {data?.length === 0 && <li className={styles.deviceMeta}>No other sessions.</li>}
      </ul>
    </Surface>
  );
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
