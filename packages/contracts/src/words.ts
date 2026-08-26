import { Money } from './money.js';

/**
 * Amounts in words, Indian style.
 *
 * Rule 46 requires the amount in words on a tax invoice, and PRD AC8 restates
 * it. The grouping is lakh and crore, not million and billion — writing
 * "One Million Two Hundred Thousand" on an Indian invoice is not a stylistic
 * choice, it is wrong, and it is the sort of thing a customer notices before
 * anything else on the page.
 *
 * Worth doing carefully because it is the one figure on the document that
 * cannot be checked by adding a column up. If the words disagree with the
 * numerals, the words are what a court reads.
 */

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
] as const;

const TENS = [
  '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety',
] as const;

/** 0–99. The teens are irregular in English, hence the lookup rather than arithmetic. */
function underHundred(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  const tens = TENS[Math.floor(n / 10)] ?? '';
  const ones = ONES[n % 10] ?? '';
  return ones ? `${tens}-${ones}` : tens;
}

/** 0–999. */
function underThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;

  if (hundreds === 0) return underHundred(rest);
  const head = `${ONES[hundreds]} Hundred`;
  // "Two Hundred and Five" — the "and" is standard in Indian and British usage.
  return rest ? `${head} and ${underHundred(rest)}` : head;
}

/**
 * The Indian grouping: the last three digits, then pairs.
 *
 *   12,34,56,789 → 12 crore, 34 lakh, 56 thousand, 789
 *
 * Not 123,456,789 → 123 million. The difference matters from ₹1,00,000 upward,
 * which is most invoices worth writing words on.
 */
export function numberToIndianWords(value: number): string {
  if (!Number.isFinite(value)) throw new TypeError('Cannot express a non-finite number in words');
  if (value < 0) return `Minus ${numberToIndianWords(Math.abs(value))}`;
  if (value === 0) return 'Zero';

  const parts: string[] = [];

  const crore = Math.floor(value / 10_000_000);
  const lakh = Math.floor((value % 10_000_000) / 100_000);
  const thousand = Math.floor((value % 100_000) / 1000);
  const rest = value % 1000;

  // Above 99 crore the count itself needs grouping — "One Lakh Crore" and so on.
  if (crore > 0) {
    parts.push(`${crore > 999 ? numberToIndianWords(crore) : underThousand(crore)} Crore`);
  }
  if (lakh > 0) parts.push(`${underThousand(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${underThousand(thousand)} Thousand`);
  if (rest > 0) parts.push(underThousand(rest));

  return parts.join(' ');
}

/**
 * A money amount as it appears on an invoice.
 *
 * Paise are rendered as their own clause, because "Rupees Forty and Fifty Paise"
 * is how the amount is read aloud, and "Only" closes the line so nothing can be
 * appended to it — which is why the convention exists at all.
 */
export function amountInWords(
  amount: Money | string,
  currency: 'INR' | string = 'INR',
): string {
  const decimal = typeof amount === 'string' ? Money.of(amount) : amount;
  const negative = decimal.isNegative();
  const absolute = decimal.abs().round(2);

  const asString = absolute.toString();
  const [wholePart = '0', fractionPart = '0000'] = asString.split('.');

  const rupees = Number(wholePart);
  // Round the ledger's four decimal places to the two an invoice states.
  const paise = Math.round(Number(`0.${fractionPart}`) * 100);

  if (currency !== 'INR') {
    // Other currencies do not take lakh and crore. Presented plainly rather
    // than in a grouping that would be wrong for them.
    return `${currency} ${absolute.toString()}`;
  }

  const unit = 'Rupees';
  const clauses: string[] = [];

  // A rupee count of zero still needs saying when there are paise.
  if (rupees > 0 || paise === 0) {
    clauses.push(`${unit} ${numberToIndianWords(rupees)}`);
  }
  if (paise > 0) {
    clauses.push(`${rupees > 0 ? 'and ' : ''}${numberToIndianWords(paise)} Paise`);
  }

  const words = clauses.join(' ');
  return `${negative ? 'Minus ' : ''}${words} Only`;
}
