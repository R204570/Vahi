import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import styles from './Field.module.css';

/**
 * A labelled input.
 *
 * Everything an accessible field needs, done once so no form has to remember:
 * the label is associated by id, the hint and the error are announced through
 * `aria-describedby`, the invalid state is on the input rather than only in the
 * colour, and errors use `role="alert"` so a screen reader hears them when they
 * appear rather than when the user next tabs past.
 *
 * Errors read as instructions — "Enter the customer's GSTIN" — not as
 * accusations. The person filling in an invoice at six in the evening is doing
 * their best.
 */
export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> {
  readonly label: string;
  readonly hint?: string;
  readonly errors?: readonly string[];
  readonly suffix?: ReactNode;
  readonly mono?: boolean;
}

export function Field({ label, hint, errors, suffix, mono, ...input }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const invalid = Boolean(errors?.length);

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {input.required && (
          <span className={styles.required} aria-hidden="true">
            *
          </span>
        )}
      </label>

      <div className={styles.control} data-invalid={invalid || undefined}>
        <input
          id={id}
          className={styles.input}
          data-mono={mono || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={[hint && hintId, invalid && errorId].filter(Boolean).join(' ') || undefined}
          {...input}
        />
        {suffix && <span className={styles.suffix}>{suffix}</span>}
      </div>

      {hint && !invalid && (
        <p className={styles.hint} id={hintId}>
          {hint}
        </p>
      )}

      {invalid && (
        <p className={styles.error} id={errorId} role="alert">
          {errors![0]}
        </p>
      )}
    </div>
  );
}

/** A select, kept in step with Field so a form reads consistently. */
export function SelectField({
  label,
  hint,
  errors,
  children,
  ...select
}: {
  readonly label: string;
  readonly hint?: string;
  readonly errors?: readonly string[];
  readonly children: ReactNode;
} & Omit<InputHTMLAttributes<HTMLSelectElement>, 'className'>) {
  const id = useId();
  const invalid = Boolean(errors?.length);

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {select.required && (
          <span className={styles.required} aria-hidden="true">
            *
          </span>
        )}
      </label>

      <div className={styles.control} data-invalid={invalid || undefined}>
        <select id={id} className={styles.input} aria-invalid={invalid || undefined} {...select}>
          {children}
        </select>
      </div>

      {hint && !invalid && <p className={styles.hint}>{hint}</p>}
      {invalid && (
        <p className={styles.error} role="alert">
          {errors![0]}
        </p>
      )}
    </div>
  );
}
