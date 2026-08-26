import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { loginSchema, registerSchema } from '@vahi/contracts';
import { useState } from 'react';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Field } from '../../ui/primitives/Field.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import styles from './SignIn.module.css';

/**
 * Sign in and create an account — a bare split panel (PRD §6.2).
 *
 * One screen for both, because the alternative is two screens where people
 * repeatedly land on the wrong one. The left panel carries the product's
 * character; the right panel is the shortest path to being signed in.
 */
export function SignIn() {
  const [mode, setMode] = useState<'sign-in' | 'register'>('sign-in');

  return (
    <div className={styles.split}>
      <aside className={styles.pitch} aria-hidden="true">
        <div className={styles.brand}>
          <span className={styles.mark}>Vahi</span>
          <span className={styles.dot} />
        </div>

        <p className={styles.line}>
          Books that <em>close themselves.</em>
        </p>

        <dl className={styles.points}>
          <div>
            <dt>Gapless by construction</dt>
            <dd>
              Invoice numbers are allocated under a lock inside the posting
              transaction. A failed save returns the number instead of leaving a
              hole an officer will ask about.
            </dd>
          </div>
          <div>
            <dt>The ledger cannot go out of balance</dt>
            <dd>
              Not "should not" — the database rejects an unbalanced voucher at
              commit, whatever the application believes.
            </dd>
          </div>
          <div>
            <dt>Every change is on the record</dt>
            <dd>
              A hash-chained audit trail that nobody, including us, can edit
              after the fact.
            </dd>
          </div>
        </dl>

        <p className={styles.foot}>Made for Indian GST. Data stays in India.</p>
      </aside>

      <main className={styles.panel}>
        <Surface role="field-group" as="div" className={styles.form}>
          {mode === 'sign-in' ? <SignInForm /> : <RegisterForm />}

          <p className={styles.swap}>
            {mode === 'sign-in' ? (
              <>
                New here?{' '}
                <button type="button" onClick={() => setMode('register')}>
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button type="button" onClick={() => setMode('sign-in')}>
                  Sign in
                </button>
              </>
            )}
          </p>
        </Surface>
      </main>
    </div>
  );
}

function SignInForm() {
  const navigate = useNavigate();
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [needsTotp, setNeedsTotp] = useState(false);

  const signIn = useMutation({
    mutationFn: (form: FormData) => {
      const parsed = loginSchema.safeParse({
        email: form.get('email'),
        password: form.get('password'),
        totp: form.get('totp') || undefined,
        trustDevice: form.get('trustDevice') === 'on',
      });
      if (!parsed.success) {
        throw new ApiError(
          {
            type: 'validation',
            title: 'Check these fields',
            status: 422,
            errors: fieldErrors(parsed.error.issues),
          },
          422,
        );
      }
      return api.post<{ outcome: string }>('/auth/login', parsed.data);
    },
    onSuccess: (result) => {
      if (result.outcome === 'mfa_required') {
        setNeedsTotp(true);
        setErrors({});
        return;
      }
      // Full reload rather than a router push: the session cookie has just
      // changed, and every cached query should be rebuilt against it.
      window.location.assign(consumeIntendedPath());
    },
    onError: (error) => {
      setErrors(error instanceof ApiError ? error.fieldErrors : {});
    },
  });

  void navigate;

  return (
    <form
      className={styles.fields}
      onSubmit={(event) => {
        event.preventDefault();
        signIn.mutate(new FormData(event.currentTarget));
      }}
      noValidate
    >
      <header className={styles.head}>
        <h1>Sign in</h1>
        <p>Pick up where your books left off.</p>
      </header>

      <Field label="Email" name="email" type="email" autoComplete="username" required errors={errors.email} autoFocus />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        errors={errors.password}
      />

      {needsTotp && (
        <Field
          label="Authenticator code"
          name="totp"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          hint="The six-digit code from your authenticator app."
          errors={errors.totp}
          autoFocus
          required
        />
      )}

      <label className={styles.checkbox}>
        <input type="checkbox" name="trustDevice" />
        <span>Trust this device for 30 days</span>
      </label>

      {signIn.error instanceof ApiError && Object.keys(errors).length === 0 && (
        <p className={styles.error} role="alert">
          {signIn.error.message}
        </p>
      )}

      <Button type="submit" variant="primary" fullWidth loading={signIn.isPending}>
        {needsTotp ? 'Verify and sign in' : 'Sign in'}
      </Button>
    </form>
  );
}

function RegisterForm() {
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const register = useMutation({
    mutationFn: (form: FormData) => {
      const parsed = registerSchema.safeParse({
        email: form.get('email'),
        password: form.get('password'),
        fullName: form.get('fullName'),
        organizationName: form.get('organizationName'),
        organizationKind: 'business',
        acceptedTerms: form.get('acceptedTerms') === 'on',
      });
      if (!parsed.success) {
        throw new ApiError(
          {
            type: 'validation',
            title: 'Check these fields',
            status: 422,
            errors: fieldErrors(parsed.error.issues),
          },
          422,
        );
      }
      return api.post<{ ok: boolean }>('/auth/register', parsed.data);
    },
    onSuccess: () => window.location.assign('/onboarding'),
    onError: (error) => setErrors(error instanceof ApiError ? error.fieldErrors : {}),
  });

  return (
    <form
      className={styles.fields}
      onSubmit={(event) => {
        event.preventDefault();
        register.mutate(new FormData(event.currentTarget));
      }}
      noValidate
    >
      <header className={styles.head}>
        <h1>Create an account</h1>
        <p>Set up your first set of books. It takes a couple of minutes.</p>
      </header>

      <Field label="Your name" name="fullName" autoComplete="name" required errors={errors.fullName} autoFocus />
      <Field label="Work email" name="email" type="email" autoComplete="username" required errors={errors.email} />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        hint="At least 12 characters. A phrase you will remember beats a word with symbols in it."
        errors={errors.password}
      />
      <Field
        label="Business name"
        name="organizationName"
        autoComplete="organization"
        required
        errors={errors.organizationName}
      />

      <label className={styles.checkbox}>
        <input type="checkbox" name="acceptedTerms" required />
        <span>I accept the terms of service and the privacy policy.</span>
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
  );
}

/**
 * Zod issues to the shape the fields expect. The same schemas run on the server
 * (TR-5.2), so a rule can never be stricter in one place than the other — but
 * validating here too means the user is told before a round trip.
 */
/**
 * Where the user was headed before being asked to sign in. Read once and
 * cleared, so a later visit to the sign-in page does not bounce them somewhere
 * they no longer meant to go.
 */
function consumeIntendedPath(): string {
  try {
    const path = sessionStorage.getItem('vahi.after-sign-in');
    sessionStorage.removeItem('vahi.after-sign-in');
    // Same-origin paths only. An open redirect here would let a phishing link
    // send someone off-site immediately after they typed their password.
    return path && path.startsWith('/') && !path.startsWith('//') ? path : '/';
  } catch {
    return '/';
  }
}

function fieldErrors(issues: readonly { path: PropertyKey[]; message: string }[]) {
  const result: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.join('.') || '_';
    (result[key] ??= []).push(issue.message);
  }
  return result;
}
