import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '../../ui/primitives/Link.tsx';
import { resetPasswordSchema } from '@vahi/contracts';
import { useState } from 'react';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field } from '../../ui/primitives/Field.tsx';
import { AuthLayout } from './AuthLayout.tsx';
import { fieldErrors } from './helpers.ts';
import styles from './auth.module.css';

/**
 * Setting a new password from a reset link.
 *
 * The token's validity is checked before the form is shown. Letting someone
 * choose a password, type it twice, submit, and only then learn the link
 * expired forty minutes ago is a small cruelty that costs one request to avoid.
 */
export function ResetPassword() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);

  const { data: check, isPending: checking } = useQuery({
    queryKey: ['auth', 'reset-token', token],
    queryFn: () => api.get<{ valid: boolean }>('/auth/reset-password/check', { token }),
    enabled: token.length > 0,
    retry: false,
  });

  const reset = useMutation({
    mutationFn: (form: FormData) => {
      const parsed = resetPasswordSchema.safeParse({
        token,
        newPassword: form.get('newPassword'),
        confirmPassword: form.get('confirmPassword'),
      });
      if (!parsed.success) {
        throw new ApiError(
          { type: 'validation', title: 'Check these fields', status: 422, errors: fieldErrors(parsed.error.issues) },
          422,
        );
      }
      return api.post<void>('/auth/reset-password', {
        token: parsed.data.token,
        newPassword: parsed.data.newPassword,
        confirmPassword: parsed.data.confirmPassword,
      });
    },
    onSuccess: () => setDone(true),
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  if (!token || (!checking && check?.valid === false)) {
    return (
      <AuthLayout
        title="That link has expired"
        lead="Reset links work once and last 30 minutes."
        footer={<Link to="/sign-in">Back to log in</Link>}
      >
        <p className={styles.notice}>
          Request a new one and it will arrive in a moment.
        </p>
        <Link to="/forgot-password">
          <Button variant="primary" fullWidth>
            Request a new link
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout
        title="Password changed"
        lead="Every session has been signed out, including any that were not yours."
        footer={<Link to="/sign-in">Log in</Link>}
      >
        <p className={styles.notice}>
          If you were locked out because someone else had access, they no longer
          do. Turning on two-factor authentication in Settings is the next thing
          worth doing.
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password" lead="Make it long. Length beats symbols.">
      <form
        className={styles.fields}
        onSubmit={(event) => {
          event.preventDefault();
          reset.mutate(new FormData(event.currentTarget));
        }}
        noValidate
      >
        <Field
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          required
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          errors={errors.newPassword}
        />

        <LengthMeter value={password} />

        <Field
          label="Confirm password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          errors={errors.confirmPassword}
        />

        {reset.error instanceof ApiError && Object.keys(errors).length === 0 && (
          <p className={styles.error} role="alert">
            {reset.error.message}
          </p>
        )}

        <Button type="submit" variant="primary" fullWidth loading={reset.isPending}>
          Change password
        </Button>
      </form>
    </AuthLayout>
  );
}

/**
 * Reports length against the policy, not a strength "score".
 *
 * A score is a guess dressed up as a measurement: it will happily call a
 * twelve-character dictionary word "strong" and teach the user the wrong
 * lesson. Twelve characters is the rule the server actually enforces, so that
 * is what this shows.
 */
export function LengthMeter({ value }: { readonly value: string }) {
  const minimum = 12;
  const progress = Math.min(100, (value.length / minimum) * 100);
  const short = value.length < minimum;

  return (
    <div className={styles.meter}>
      <div className={styles.meterTrack}>
        <div
          className={styles.meterFill}
          data-weak={short ? 'true' : undefined}
          style={{ width: `${progress}%` }}
        />
      </div>
      <p className={styles.meterNote} aria-live="polite">
        {value.length === 0
          ? `At least ${minimum} characters.`
          : short
            ? `${minimum - value.length} more character${minimum - value.length === 1 ? '' : 's'} to go.`
            : 'Long enough. A phrase you will remember beats a word with symbols in it.'}
      </p>
    </div>
  );
}
