import { formatIndian } from '@vahi/contracts';
import type { Money as MoneyValue } from '@vahi/contracts';
import styles from './Money.module.css';

/**
 * Every monetary figure in the interface goes through here.
 *
 * technical_req.md §1: floating point MUST NOT be used for money anywhere, at
 * any layer, *including the browser*. Amounts arrive from the API as decimal
 * strings and stay strings; this component formats for display and never
 * computes. `no-float-money` fails the build on arithmetic that tries.
 *
 * Presentation decisions that live here rather than in every call site:
 *
 *   - lakh/crore grouping (TR-6.7 — presentation only, never the stored value)
 *   - tabular numerals, so a column of figures lines up digit for digit
 *   - the currency mark set small and raised, so the eye lands on the number
 *   - negatives in the negative colour, and never in parentheses: brackets are
 *     an accounting convention that non-accountants misread as a footnote
 */

export interface MoneyProps {
  /** A decimal string from the API, or a Money. Never a number. */
  readonly value: string | MoneyValue;
  readonly currency?: string;
  /** Hide the currency mark where a column header already says it. */
  readonly showCurrency?: boolean;
  readonly decimals?: number;
  /** Colour by sign. Off by default: most figures are not gains or losses. */
  readonly signed?: boolean;
  readonly size?: 'inline' | 'display';
  readonly className?: string;
}

const CURRENCY_MARKS: Readonly<Record<string, string>> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AED: 'د.إ',
  SGD: 'S$',
};

export function Money({
  value,
  currency = 'INR',
  showCurrency = true,
  decimals = 2,
  signed = false,
  size = 'inline',
  className,
}: MoneyProps) {
  const raw = typeof value === 'string' ? value : value.toString();
  const negative = raw.trimStart().startsWith('-');
  const formatted = formatIndian(raw.replace('-', ''), { decimals });
  const mark = CURRENCY_MARKS[currency] ?? currency;

  const tone = signed ? (negative ? 'neg' : 'pos') : undefined;

  return (
    <span
      className={[styles.money, styles[size], className].filter(Boolean).join(' ')}
      data-tone={tone}
      data-numeric
      /* The screen reader gets the plain amount; the visual grouping and the
         raised currency mark would otherwise be read out as punctuation. */
      aria-label={`${negative ? 'minus ' : ''}${formatted} ${currency}`}
    >
      {negative && <span aria-hidden="true">−</span>}
      {showCurrency && (
        <span className={styles.mark} aria-hidden="true">
          {mark}
        </span>
      )}
      <span aria-hidden="true">{formatted}</span>
    </span>
  );
}

/**
 * A quantity — same tabular treatment, no currency, and trailing zeros trimmed
 * because "12 bags" reads better than "12.0000 bags".
 */
export function Quantity({
  value,
  uom,
  className,
}: {
  readonly value: string;
  readonly uom?: string | null;
  readonly className?: string;
}) {
  const trimmed = value.includes('.') ? value.replace(/\.?0+$/, '') : value;

  return (
    <span className={[styles.quantity, className].filter(Boolean).join(' ')} data-numeric>
      {trimmed}
      {uom && <span className={styles.uom}>{uom}</span>}
    </span>
  );
}

/** A percentage, for tax rates. Same reasoning: trim the noise. */
export function Percent({ value }: { readonly value: string }) {
  const trimmed = value.includes('.') ? value.replace(/\.?0+$/, '') : value;
  return (
    <span className={styles.percent} data-numeric>
      {trimmed}%
    </span>
  );
}
