import { z } from 'zod';
import { isoDateSchema } from './fiscal.js';

/**
 * The ledger vocabulary — shared by every module that posts, and by the browser.
 * These mirror the PostgreSQL enums in database.md §6; the migration and this
 * file are checked against each other by a test, so a drift is caught in CI.
 */

export const VOUCHER_KINDS = [
  'sales_invoice',
  'bill_of_supply',
  'export_invoice',
  'credit_note',
  'debit_note',
  'delivery_challan',
  'quotation',
  'proforma',
  'purchase_bill',
  'purchase_return',
  'receipt',
  'payment',
  'contra',
  'journal',
  'stock_journal',
  'stock_transfer',
  'depreciation',
  'opening_balance',
  'closing',
] as const;

export type VoucherKind = (typeof VOUCHER_KINDS)[number];
export const voucherKindSchema = z.enum(VOUCHER_KINDS);

export const VOUCHER_STATUSES = [
  'draft',
  'pending_approval',
  'posted',
  'amended',
  'cancelled',
] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];
export const voucherStatusSchema = z.enum(VOUCHER_STATUSES);

export const TAX_COMPONENTS = ['cgst', 'sgst', 'igst', 'cess', 'tds', 'tcs'] as const;
export type TaxComponent = (typeof TAX_COMPONENTS)[number];
export const taxComponentSchema = z.enum(TAX_COMPONENTS);

export const ACCOUNT_NATURES = ['asset', 'liability', 'income', 'expense', 'equity'] as const;
export type AccountNature = (typeof ACCOUNT_NATURES)[number];
export const accountNatureSchema = z.enum(ACCOUNT_NATURES);

export const ACCOUNT_KINDS = [
  'general',
  'party',
  'bank',
  'cash',
  'tax',
  'stock',
  'round_off',
  'retained',
] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];
export const accountKindSchema = z.enum(ACCOUNT_KINDS);

/** Debit increases these; credit increases the rest. Drives sign presentation. */
export const DEBIT_POSITIVE_NATURES: readonly AccountNature[] = ['asset', 'expense'];

export function normalBalanceOf(nature: AccountNature): 'DR' | 'CR' {
  return DEBIT_POSITIVE_NATURES.includes(nature) ? 'DR' : 'CR';
}

/**
 * A single side of a double entry. Exactly one of debit/credit is non-zero —
 * the database enforces it with `CHECK ((debit = 0) <> (credit = 0))`, so the
 * schema here is the same rule stated once more at the boundary.
 */
export const postingSchema = z
  .object({
    accountId: z.string().uuid(),
    partyId: z.string().uuid().nullish(),
    costCentreId: z.string().uuid().nullish(),
    debit: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
    credit: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
    currency: z.string().length(3).default('INR'),
    narration: z.string().max(500).nullish(),
  })
  .refine(
    (p) => (Number(p.debit) === 0) !== (Number(p.credit) === 0),
    'A posting is either a debit or a credit, never both and never neither',
  );

export type Posting = z.infer<typeof postingSchema>;

export const VOUCHER_KIND_LABELS: Readonly<Record<VoucherKind, string>> = Object.freeze({
  sales_invoice: 'Tax invoice',
  bill_of_supply: 'Bill of supply',
  export_invoice: 'Export invoice',
  credit_note: 'Credit note',
  debit_note: 'Debit note',
  delivery_challan: 'Delivery challan',
  quotation: 'Quotation',
  proforma: 'Proforma invoice',
  purchase_bill: 'Purchase bill',
  purchase_return: 'Purchase return',
  receipt: 'Receipt',
  payment: 'Payment',
  contra: 'Contra',
  journal: 'Journal',
  stock_journal: 'Stock journal',
  stock_transfer: 'Stock transfer',
  depreciation: 'Depreciation',
  opening_balance: 'Opening balance',
  closing: 'Closing entry',
});

/** Which kinds carry GST and therefore flow into returns. */
export const GST_BEARING_KINDS: readonly VoucherKind[] = [
  'sales_invoice',
  'export_invoice',
  'credit_note',
  'debit_note',
  'purchase_bill',
  'purchase_return',
];

/** Which kinds move stock. */
export const STOCK_MOVING_KINDS: readonly VoucherKind[] = [
  'sales_invoice',
  'export_invoice',
  'credit_note',
  'delivery_challan',
  'purchase_bill',
  'purchase_return',
  'stock_journal',
  'stock_transfer',
];

export const REGISTRATION_TYPES = ['regular', 'composition', 'casual', 'sez', 'isd'] as const;
export type RegistrationType = (typeof REGISTRATION_TYPES)[number];

export const ENTITY_TYPES = [
  'proprietorship',
  'partnership',
  'llp',
  'private_limited',
  'public_limited',
  'huf',
  'trust',
  'society',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const ENTITY_TYPE_LABELS: Readonly<Record<EntityType, string>> = Object.freeze({
  proprietorship: 'Proprietorship',
  partnership: 'Partnership firm',
  llp: 'Limited liability partnership',
  private_limited: 'Private limited company',
  public_limited: 'Public limited company',
  huf: 'Hindu undivided family',
  trust: 'Trust',
  society: 'Society',
});

export const periodLockSchema = z.object({
  lockedFrom: isoDateSchema,
  lockedTo: isoDateSchema,
  reason: z.string().min(3).max(280),
});

export const VALUATION_METHODS = ['fifo', 'weighted_average'] as const;
export type ValuationMethod = (typeof VALUATION_METHODS)[number];

export const ROUNDING_POLICIES = ['nearest_1', 'nearest_5p', 'none'] as const;
export type RoundingPolicy = (typeof ROUNDING_POLICIES)[number];
