import { useMutation } from '@tanstack/react-query';
import { Link } from '../../ui/primitives/Link.tsx';
import { loginSchema } from '@vahi/contracts';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field } from '../../ui/primitives/Field.tsx';
import { AuthLayout } from './AuthLayout.tsx';
import { consumeIntendedPath, fieldErrors } from './helpers.ts';
import styles from './auth.module.css';

export function SignIn() {
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [needsTotp, setNeedsTotp] = useState(false);

  /**
   * The credentials have to travel again with the second factor, and asking the
   * user to retype them would be indefensible. Held in a ref rather than in
   * state: it does not survive a reload, it is not part of any render snapshot,
   * and it is wiped the moment it is no longer needed.
   */
  const pending = useRef<{ email: string; password: string } | null>(null);
  useEffect(() => () => { pending.current = null; }, []);

  const signIn = useMutation({
    mutationFn: (form: FormData) => {
      const email = (form.get('email') as string | null) ?? pending.current?.email ?? '';
      const password = (form.get('password') as string | null) ?? pending.current?.password ?? '';

      const parsed = loginSchema.safeParse({
        email,
        password,
        totp: form.get('totp') || undefined,
        trustDevice: form.get('trustDevice') === 'on',
      });
      if (parsed.success) pending.current = { email, password };
      if (!parsed.success) {
        throw new ApiError(
          { type: 'validation', title: 'Check these fields', status: 422, errors: fieldErrors(parsed.error.issues) },
          422,
        );
      }
      return api.post<{ outcome: string }>('/auth/login', parsed.data);
    },
    onSuccess: (result) => {
      if (result.outcome === 'mfa_required') {
        // The password was right. Ask for the second factor without making them
        // retype anything — and say so, so it does not read as a failure.
        setNeedsTotp(true);
        setErrors({});
        return;
      }
      pending.current = null;
      // A full navigation, not a router push: the session cookie has just
      // changed and every cached query should be rebuilt against it.
      window.location.assign(consumeIntendedPath());
    },
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  return (
    <AuthLayout
      title={needsTotp ? 'One more step' : 'Log in'}
      lead={
        needsTotp
          ? 'Enter the six-digit code from your authenticator app.'
          : 'Pick up where your books left off.'
      }
      footer={
        <>
          New here? <Link to="/sign-up">Create an account</Link>
        </>
      }
    >
      <form
        className={styles.fields}
        onSubmit={(event) => {
          event.preventDefault();
          signIn.mutate(new FormData(event.currentTarget));
        }}
        noValidate
      >
        {!needsTotp && (
          <>
            <Field
              label="Email"
              name="email"
              type="email"
              autoComplete="username"
              required
              autoFocus
              errors={errors.email}
            />
            <Field
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              errors={errors.password}
            />

            <div className={styles.row}>
              <label className={styles.checkbox}>
                <input type="checkbox" name="trustDevice" />
                <span>Trust this device for 30 days</span>
              </label>
              <Link to="/forgot-password" className={styles.link}>
                Forgot password?
              </Link>
            </div>
          </>
        )}

        {needsTotp && (
          <>
            <Field
              label="Authenticator code"
              name="totp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              mono
              required
              autoFocus
              hint="Or use one of your backup codes if you cannot reach your phone."
              errors={errors.totp}
            />
          </>
        )}

        {signIn.error instanceof ApiError && Object.keys(errors).length === 0 && (
          <p className={styles.error} role="alert">
            {signIn.error.message}
          </p>
        )}

        <Button type="submit" variant="primary" fullWidth loading={signIn.isPending}>
          {needsTotp ? 'Verify and log in' : 'Log in'}
        </Button>
      </form>
    </AuthLayout>
  );
}
