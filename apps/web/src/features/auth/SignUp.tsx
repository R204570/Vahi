import { useMutation } from '@tanstack/react-query';
import { Link } from '../../ui/primitives/Link.tsx';
import { registerSchema } from '@vahi/contracts';
import { useState } from 'react';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field } from '../../ui/primitives/Field.tsx';
import { AuthLayout } from './AuthLayout.tsx';
import { fieldErrors } from './helpers.ts';
import { LengthMeter } from './ResetPassword.tsx';
import styles from './auth.module.css';

export function SignUp() {
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [password, setPassword] = useState('');

  const register = useMutation({
    mutationFn: (form: FormData) => {
      const parsed = registerSchema.safeParse({
        email: form.get('email'),
        password: form.get('password'),
        fullName: form.get('fullName'),
        organizationName: form.get('organizationName'),
        organizationKind: form.get('organizationKind') === 'practice' ? 'practice' : 'business',
        acceptedTerms: form.get('acceptedTerms') === 'on',
      });
      if (!parsed.success) {
        throw new ApiError(
          { type: 'validation', title: 'Check these fields', status: 422, errors: fieldErrors(parsed.error.issues) },
          422,
        );
      }
      return api.post<{ ok: boolean }>('/auth/register', parsed.data);
    },
    // Straight into the app. Onboarding runs there, where they can already see
    // what they are setting up rather than filling in a form about nothing.
    onSuccess: () => window.location.assign('/app'),
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  return (
    <AuthLayout
      title="Create an account"
      lead="Set up your first set of books. It takes about five minutes."
      footer={
        <>
          Already have an account? <Link to="/sign-in">Log in</Link>
        </>
      }
    >
      <form
        className={styles.fields}
        onSubmit={(event) => {
          event.preventDefault();
          register.mutate(new FormData(event.currentTarget));
        }}
        noValidate
      >
        <Field
          label="Your name"
          name="fullName"
          autoComplete="name"
          required
          autoFocus
          errors={errors.fullName}
        />

        <Field
          label="Work email"
          name="email"
          type="email"
          autoComplete="username"
          required
          errors={errors.email}
        />

        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          errors={errors.password}
        />

        <LengthMeter value={password} />

        <Field
          label="Business name"
          name="organizationName"
          autoComplete="organization"
          required
          hint="You can add more companies later — one account can hold several sets of books."
          errors={errors.organizationName}
        />

        <label className={styles.checkbox}>
          <input type="checkbox" name="organizationKind" value="practice" />
          <span>I am a CA or accounting practice</span>
        </label>

        <label className={styles.checkbox}>
          <input type="checkbox" name="acceptedTerms" required />
          <span className={styles.terms}>
            I accept the <a href="/terms">terms of service</a> and the{' '}
            <a href="/privacy">privacy policy</a>.
          </span>
        </label>

        {errors.acceptedTerms && (
          <p className={styles.error} role="alert">
            {errors.acceptedTerms[0]}
          </p>
        )}

        {register.error instanceof ApiError && Object.keys(errors).length === 0 && (
          <p className={styles.error} role="alert">
            {register.error.message}
          </p>
        )}

        <Button type="submit" variant="primary" fullWidth loading={register.isPending}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
