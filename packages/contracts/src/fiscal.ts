import { z } from 'zod';

/**
 * The Indian financial year: 1 April – 31 March.
 * technical_req.md §1 — `FY 2025-26` means 2025-04-01 → 2026-03-31.
 *
 * Dates here are plain calendar dates (`YYYY-MM-DD`). A voucher date has no
 * time zone, which is why the column is DATE and never TIMESTAMPTZ.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use an ISO calendar date, YYYY-MM-DD');

export type IsoDate = string;

export interface FinancialYear {
  /** 2025 for FY 2025-26. */
  readonly startYear: number;
  readonly label: string;
  readonly startsOn: IsoDate;
  readonly endsOn: IsoDate;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function financialYearOf(date: IsoDate | Date): FinancialYear {
  const d = typeof date === 'string' ? parseIsoDate(date) : date;
  const month = d.getUTCMonth() + 1;
  const year = d.getUTCFullYear();
  const startYear = month >= 4 ? year : year - 1;
  return financialYearFromStart(startYear);
}

export function financialYearFromStart(startYear: number): FinancialYear {
  const endYear = startYear + 1;
  return {
    startYear,
    label: `FY ${startYear}-${String(endYear).slice(-2)}`,
    startsOn: `${startYear}-04-01`,
    endsOn: `${endYear}-03-31`,
  };
}

/** Accepts "FY 2025-26", "2025-26" and "2025". */
export function parseFinancialYearLabel(label: string): FinancialYear | null {
  const m = label.trim().match(/^(?:FY\s*)?(\d{4})(?:\s*-\s*(\d{2}|\d{4}))?$/i);
  if (!m) return null;
  return financialYearFromStart(Number(m[1]));
}

export function isWithinFinancialYear(date: IsoDate, fy: FinancialYear): boolean {
  return date >= fy.startsOn && date <= fy.endsOn;
}

/** GST return periods are `MMYYYY`, e.g. 072025 for July 2025. */
export function taxPeriodOf(date: IsoDate): string {
  const [y, m] = date.split('-');
  return `${m}${y}`;
}

export function taxPeriodLabel(period: string): string {
  const month = Number(period.slice(0, 2));
  const year = period.slice(2);
  const names = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${names[month - 1] ?? '?'} ${year}`;
}

/** QRMP filers report quarterly; quarters align to the financial year. */
export function quarterOf(date: IsoDate): 'Q1' | 'Q2' | 'Q3' | 'Q4' {
  const month = Number(date.slice(5, 7));
  if (month >= 4 && month <= 6) return 'Q1';
  if (month >= 7 && month <= 9) return 'Q2';
  if (month >= 10 && month <= 12) return 'Q3';
  return 'Q4';
}

export function parseIsoDate(value: IsoDate): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
}

export function toIsoDate(date: Date): IsoDate {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = parseIsoDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

/** Today in IST, which is the date a user in India means by "today". */
export function todayInIst(now: Date = new Date()): IsoDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return parts;
}

/** Statutory due dates that drive the compliance calendar. */
export const GST_DUE_DAY = Object.freeze({
  GSTR1_MONTHLY: 11,
  GSTR3B_MONTHLY: 20,
  GSTR1_QUARTERLY: 13,
  CMP08: 18,
});
