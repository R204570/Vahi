import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import styles from './Button.module.css';

/**
 * The button.
 *
 * Three variants and no more. A fourth would need a reason, and "this one is
 * slightly different" is not one — a product where every screen invents its own
 * emphasis stops telling the user what the important action is.
 *
 *   primary — the one thing this screen is for. At most one per view.
 *   default — everything else you might legitimately do here.
 *   ghost   — recedes until wanted: toolbar actions, row menus.
 *   danger  — destructive and irreversible. Deliberately rare.
 */

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  readonly variant?: 'primary' | 'default' | 'ghost' | 'danger';
  readonly size?: 'sm' | 'md';
  readonly icon?: ReactNode;
  /** The keyboard shortcut, shown inline. This is a keyboard-driven product. */
  readonly kbd?: string;
  readonly loading?: boolean;
  readonly fullWidth?: boolean;
  readonly children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size = 'md', icon, kbd, loading, fullWidth, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={rest.type ?? 'button'}
      className={styles.button}
      data-variant={variant}
      data-size={size}
      data-loading={loading ? 'true' : undefined}
      data-full={fullWidth ? 'true' : undefined}
      // A loading button that stays clickable submits twice, and on an invoice
      // form that means two invoices.
      disabled={disabled || loading}
      // Tells a screen reader the control is working rather than broken.
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner /> : icon}
      {children && <span className={styles.label}>{children}</span>}
      {kbd && (
        <kbd className={styles.kbd} aria-hidden="true">
          {kbd}
        </kbd>
      )}
    </button>
  );
});

export function IconButton({
  label,
  icon,
  ...rest
}: Omit<ButtonProps, 'children' | 'icon' | 'kbd'> & {
  readonly label: string;
  readonly icon: ReactNode;
}) {
  return (
    // An icon with no text needs an accessible name, and the tooltip is not
    // one — it never reaches a screen reader.
    <button className={styles.iconButton} aria-label={label} title={label} type="button" {...rest}>
      {icon}
    </button>
  );
}

function Spinner() {
  return (
    <svg
      className={styles.spinner}
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      fill="none"
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path
        d="M14 8a6 6 0 0 0-6-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
