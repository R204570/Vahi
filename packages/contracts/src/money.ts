import { Decimal } from 'decimal.js';

/**
 * Money — the only legal way to hold or compute a monetary amount.
 *
 * technical_req.md §1: money is NUMERIC(18,4) with an explicit currency, and
 * floating point MUST NOT be used anywhere, at any layer, including the browser.
 * That rule is only credible if there is one type that makes it easy to obey.
 *
 * Amounts travel over the wire as unformatted decimal *strings* (TR-6.7).
 * Lakh/crore grouping is presentation, applied at the very edge.
 */

Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_UP, toExpNeg: -18, toExpPos: 24 });

/** Ledger scale: NUMERIC(18,4). */
export const MONEY_SCALE = 4;

export type CurrencyCode = string & { readonly __brand?: 'CurrencyCode' };

export class CurrencyMismatchError extends Error {
  constructor(a: string, b: string) {
    super(`Cannot combine ${a} with ${b}. Convert explicitly at a stated exchange rate.`);
    this.name = 'CurrencyMismatchError';
  }
}

export class Money {
  private constructor(
    private readonly amount: Decimal,
    readonly currency: CurrencyCode,
  ) {}

  static of(value: string | number | Decimal, currency: CurrencyCode = 'INR'): Money {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) {
      // A non-integer number literal has already lost precision before we see it.
      throw new TypeError(
        `Money.of received the float ${value}. Pass a string ("1234.56") to preserve precision.`,
      );
    }
    return new Money(new Decimal(value), currency);
  }

  static zero(currency: CurrencyCode = 'INR'): Money {
    return new Money(new Decimal(0), currency);
  }

  static sum(items: readonly Money[], currency: CurrencyCode = 'INR'): Money {
    return items.reduce<Money>((acc, m) => acc.plus(m), Money.zero(currency));
  }

  private guard(other: Money): void {
    if (this.currency !== other.currency) {
      throw new CurrencyMismatchError(this.currency, other.currency);
    }
  }

  plus(other: Money): Money {
    this.guard(other);
    return new Money(this.amount.plus(other.amount), this.currency);
  }

  minus(other: Money): Money {
    this.guard(other);
    return new Money(this.amount.minus(other.amount), this.currency);
  }

  /** Multiplication by a scalar — a quantity or a rate, never another Money. */
  times(factor: string | number | Decimal): Money {
    return new Money(this.amount.times(new Decimal(factor)), this.currency);
  }

  dividedBy(divisor: string | number | Decimal): Money {
    return new Money(this.amount.dividedBy(new Decimal(divisor)), this.currency);
  }

  /** Percentage of this amount, e.g. GST at 18. */
  percent(rate: string | number | Decimal): Money {
    return new Money(this.amount.times(new Decimal(rate)).dividedBy(100), this.currency);
  }

  negated(): Money {
    return new Money(this.amount.negated(), this.currency);
  }

  abs(): Money {
    return new Money(this.amount.abs(), this.currency);
  }

  /** Round to the ledger scale. Half-up, the convention Indian tax practice expects. */
  round(dp: number = MONEY_SCALE): Money {
    return new Money(this.amount.toDecimalPlaces(dp, Decimal.ROUND_HALF_UP), this.currency);
  }

  /** Round to the nearest rupee — the `nearest_1` rounding policy. */
  roundToUnit(): Money {
    return new Money(this.amount.toDecimalPlaces(0, Decimal.ROUND_HALF_UP), this.currency);
  }

  isZero(): boolean {
    return this.amount.isZero();
  }
  isNegative(): boolean {
    return this.amount.isNegative() && !this.amount.isZero();
  }
  isPositive(): boolean {
    return this.amount.greaterThan(0);
  }
  equals(other: Money): boolean {
    return this.currency === other.currency && this.amount.equals(other.amount);
  }
  greaterThan(other: Money): boolean {
    this.guard(other);
    return this.amount.greaterThan(other.amount);
  }
  lessThan(other: Money): boolean {
    this.guard(other);
    return this.amount.lessThan(other.amount);
  }

  /**
   * Split an amount across n shares without losing or inventing a paisa.
   * The remainder is distributed one unit at a time to the earliest shares —
   * the standard allocation rule, so `split(100, 3)` gives 33.34 / 33.33 / 33.33.
   */
  allocate(weights: readonly number[]): Money[] {
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0) throw new RangeError('allocate() needs at least one positive weight');

    const unit = new Decimal(10).pow(-MONEY_SCALE);
    const base = this.amount.toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_DOWN);
    const shares = weights.map((w) =>
      base.times(w).dividedBy(total).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_DOWN),
    );

    let remainder = this.amount
      .toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP)
      .minus(shares.reduce((a, b) => a.plus(b), new Decimal(0)));

    for (let i = 0; remainder.greaterThanOrEqualTo(unit) && i < shares.length; i++) {
      shares[i] = shares[i]!.plus(unit);
      remainder = remainder.minus(unit);
    }
    return shares.map((s) => new Money(s, this.currency));
  }

  /** Canonical wire format: an unformatted decimal string at ledger scale. */
  toString(): string {
    return this.amount.toFixed(MONEY_SCALE);
  }

  toJSON(): string {
    return this.toString();
  }

  toDecimal(): Decimal {
    return this.amount;
  }

  /**
   * Escape hatch for charting and layout only. Named to be greppable, because
   * anything financial that calls it is a bug.
   */
  unsafeToNumber(): number {
    return this.amount.toNumber();
  }
}

/** Presentation only (TR-6.7): 12,34,567.89 — the Indian grouping. */
export function formatIndian(value: Money | string, opts: { decimals?: number } = {}): string {
  const decimals = opts.decimals ?? 2;
  const raw = typeof value === 'string' ? value : value.toString();
  const negative = raw.startsWith('-');
  const [intPart = '0', fracPart = ''] = raw.replace('-', '').split('.');

  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;

  const frac = decimals > 0 ? `.${fracPart.padEnd(decimals, '0').slice(0, decimals)}` : '';
  return `${negative ? '-' : ''}${grouped}${frac}`;
}
