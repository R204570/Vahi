import { useMutation } from '@tanstack/react-query';
import { Link } from '../../ui/primitives/Link.tsx';
import { forgotPasswordSchema } from '@vahi/contracts';
import { useState } from 'react';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field } from '../../ui/primitives/Field.tsx';
import { AuthLayout } from './AuthLayout.tsx';
import { fieldErrors } from './helpers.ts';
import styles from './auth.module.css';

/**
 * Forgotten password.
 *
 * The confirmation is deliberately worded to be true whether or not the address
 * has an account — "if there is an account". The server behaves the same way,
 * and the two have to agree: a page that said "check your inbox" only for real
 * accounts would leak exactly what the server took care not to.
 */
export function ForgotPassword() {
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [sent, setSent] = useState(false);

  const request = useMutation({
    mutationFn: (form: FormData) => {
      const parsed = forgotPasswordSchema.safeParse({ email: form.get('email') });
      if (!parsed.success) {
        throw new ApiError(
          { type: 'validation', title: 'Check that address', status: 422, errors: fieldErrors(parsed.error.issues) },
          422,
        );
      }
      return api.post<void>('/auth/forgot-password', parsed.data);
    },
    onSuccess: () => setSent(true),
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  if (sent) {
    return (
      <AuthLayout
        title="Check your email"
        lead="If there is an account for that address, a reset link is on its way."
        footer={<Link to="/sign-in">Back to log in</Link>}
      >
        <p className={styles.notice}>
          The link works once and expires in 30 minutes. If it does not arrive,
          check the spam folder before requesting another — asking twice
          invalidates the first link.
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Reset your password"
      lead="Tell us the address on the account and we will send a link."
      footer={
        <>
          Remembered it? <Link to="/sign-in">Back to log in</Link>
        </>
      }
    >
      <form
        className={styles.fields}
        onSubmit={(event) => {
          event.preventDefault();
          request.mutate(new FormData(event.currentTarget));
        }}
        noValidate
      >
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          required
          autoFocus
          errors={errors.email}
        />

        {request.error instanceof ApiError && Object.keys(errors).length === 0 && (
          <p className={styles.error} role="alert">
            {request.error.message}
          </p>
        )}

        <Button type="submit" variant="primary" fullWidth loading={request.isPending}>
          Send reset link
        </Button>
      </form>
    </AuthLayout>
  );
}
