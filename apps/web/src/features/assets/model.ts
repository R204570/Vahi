import { Money } from '@vahi/contracts';

/** What the server sends about assets, and how these screens read it. */

export interface AssetRow {
  id: string;
  code: string;
  name: string;
  identifier: string | null;
  category: string;
  categoryName: string;
  acquiredOn: string;
  putToUseOn: string | null;
  cost: string;
  writtenOff: string;
  bookValue: string;
  status: 'in_use' | 'not_in_use' | 'sold' | 'scrapped';
  disposal: {
    on: string;
    value: string;
    bookValue: string;
    gain: string;
    reference: string | null;
    number: string | null;
  } | null;
}

export interface BillLine {
  id: string;
  description: string;
  quantity: string;
  accountCode: string;
  account: string;
  cost: string;
  remaining: string;
  bill: { id: string; number: string | null; reference: string | null; date: string; supplier: string | null };
}

export interface AssetOptions {
  categories: Array<{
    key: string;
    name: string;
    examples: string;
    accountCode: string;
    taxRate: number | null;
    lifeYears: number | null;
    depreciates: boolean;
    residualPercent: number;
  }>;
  billLines: BillLine[];
  booksBeginOn: string;
}

export interface AccountOption {
  id: string;
  code: string;
  name: string;
}

export const STATUS = {
  in_use: { label: 'In use', tone: 'pos' },
  not_in_use: { label: 'Not in use yet', tone: 'warn' },
  sold: { label: 'Sold', tone: 'neutral' },
  scrapped: { label: 'Scrapped', tone: 'neutral' },
} as const;

const AMOUNT = /^\d+(\.\d{1,2})?$/;
/** Half-typed input counts as nothing, so the page survives every keystroke. */
export const parseAmount = (value: string): Money =>
  AMOUNT.test(value) ? Money.of(value) : Money.zero();

/** 5000.0000 is how the server stores it, not how anyone types it. */
export const plain = (value: string): string => value.replace(/\.0+$|(\.\d*?)0+$/, '$1');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day} ${MONTHS[Number(month) - 1]} ${year}`;
}
