import type { ReactNode } from 'react';
import styles from './Badge.module.css';

/**
 * A status marker.
 *
 * The dot is not decoration: tone alone would be invisible to a colour-blind
 * reader, so every badge also carries its own words. `posted`, `draft` and
 * `overdue` are readable in greyscale.
 */
export type BadgeTone = 'neutral' | 'pos' | 'neg' | 'warn' | 'accent';

export function Badge({
  tone = 'neutral',
  dot = false,
  children,
}: {
  readonly tone?: BadgeTone;
  readonly dot?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <span className={styles.badge} data-tone={tone}>
      {dot && <span className={styles.dot} aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Voucher status to a tone, decided once so two screens cannot disagree. */
export function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'posted':
      return 'pos';
    case 'cancelled':
      return 'neg';
    case 'pending_approval':
      return 'warn';
    case 'amended':
      return 'accent';
    default:
      return 'neutral';
  }
}

export function statusLabel(status: string): string {
  return status.replace(/_/g, ' ');
}
