import type { AccountNature } from '@vahi/contracts';
import { SYSTEM_ACCOUNT_CODES } from '../../modules/ledger/contracts/accounts.js';

/**
 * The chart of accounts every new company starts with.
 *
 * Grouped under Schedule III heads so the balance sheet and P&L come out in the
 * statutory shape without anyone mapping accounts by hand later. Codes are
 * stable — voucher types refer to accounts by role, and this table is what turns
 * a role into an account (see ChartOfAccountsResolver).
 *
 * A company can add, rename and re-group freely; the `isSystem` accounts are the
 * ones the posting engine needs to exist, so they cannot be deleted.
 */

export interface SeedGroup {
  readonly name: string;
  readonly nature: AccountNature;
  readonly schedule3Head: string;
  readonly parent?: string;
  readonly sortOrder: number;
}

export interface SeedAccount {
  readonly code: string;
  readonly name: string;
  readonly group: string;
  readonly kind: 'general' | 'party' | 'bank' | 'cash' | 'tax' | 'stock' | 'round_off' | 'retained' | 'fixed_asset';
  readonly isSystem: boolean;
}

export const SEED_GROUPS: readonly SeedGroup[] = [
  // Assets
  { name: 'Current Assets', nature: 'asset', schedule3Head: 'Current Assets', sortOrder: 100 },
  { name: 'Cash & Bank', nature: 'asset', schedule3Head: 'Cash and Cash Equivalents', parent: 'Current Assets', sortOrder: 110 },
  { name: 'Trade Receivables', nature: 'asset', schedule3Head: 'Trade Receivables', parent: 'Current Assets', sortOrder: 120 },
  { name: 'Inventory', nature: 'asset', schedule3Head: 'Inventories', parent: 'Current Assets', sortOrder: 130 },
  { name: 'Duties & Taxes (Input)', nature: 'asset', schedule3Head: 'Other Current Assets', parent: 'Current Assets', sortOrder: 140 },
  { name: 'Fixed Assets', nature: 'asset', schedule3Head: 'Property, Plant and Equipment', sortOrder: 200 },
  { name: 'Intangible Assets', nature: 'asset', schedule3Head: 'Other Intangible Assets', sortOrder: 210 },

  // Liabilities
  { name: 'Current Liabilities', nature: 'liability', schedule3Head: 'Current Liabilities', sortOrder: 300 },
  { name: 'Trade Payables', nature: 'liability', schedule3Head: 'Trade Payables', parent: 'Current Liabilities', sortOrder: 310 },
  { name: 'Duties & Taxes (Output)', nature: 'liability', schedule3Head: 'Other Current Liabilities', parent: 'Current Liabilities', sortOrder: 320 },
  { name: 'Loans', nature: 'liability', schedule3Head: 'Borrowings', sortOrder: 400 },

  // Equity
  { name: 'Capital', nature: 'equity', schedule3Head: 'Equity', sortOrder: 500 },
  { name: 'Reserves & Surplus', nature: 'equity', schedule3Head: 'Other Equity', sortOrder: 510 },

  // Income and expense
  { name: 'Revenue', nature: 'income', schedule3Head: 'Revenue from Operations', sortOrder: 600 },
  { name: 'Other Income', nature: 'income', schedule3Head: 'Other Income', sortOrder: 610 },
  { name: 'Direct Expenses', nature: 'expense', schedule3Head: 'Cost of Materials Consumed', sortOrder: 700 },
  // Its own head in Schedule III, so it cannot hide inside "Other Expenses".
  { name: 'Depreciation & Amortisation', nature: 'expense', schedule3Head: 'Depreciation and Amortisation Expense', sortOrder: 705 },
  { name: 'Indirect Expenses', nature: 'expense', schedule3Head: 'Other Expenses', sortOrder: 710 },
];

export const SEED_ACCOUNTS: readonly SeedAccount[] = [
  { code: SYSTEM_ACCOUNT_CODES.cash, name: 'Cash in Hand', group: 'Cash & Bank', kind: 'cash', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.bank, name: 'Bank Accounts', group: 'Cash & Bank', kind: 'bank', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.receivable, name: 'Sundry Debtors', group: 'Trade Receivables', kind: 'party', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.stock, name: 'Stock in Hand', group: 'Inventory', kind: 'stock', isSystem: true },

  // Input tax credit — what the business has paid and can claim back.
  { code: SYSTEM_ACCOUNT_CODES.cgstInput, name: 'CGST Input Credit', group: 'Duties & Taxes (Input)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.sgstInput, name: 'SGST Input Credit', group: 'Duties & Taxes (Input)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.igstInput, name: 'IGST Input Credit', group: 'Duties & Taxes (Input)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.cessInput, name: 'Cess Input Credit', group: 'Duties & Taxes (Input)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.tdsReceivable, name: 'TDS Receivable', group: 'Duties & Taxes (Input)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.tcsReceivable, name: 'TCS Receivable', group: 'Duties & Taxes (Input)', kind: 'tax', isSystem: true },

  // What the business owns and uses, at cost. The `fixed_asset` kind is what
  // lets a bill line be booked here and then found by the asset register.
  { code: SYSTEM_ACCOUNT_CODES.land, name: 'Land', group: 'Fixed Assets', kind: 'fixed_asset', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.buildings, name: 'Buildings', group: 'Fixed Assets', kind: 'fixed_asset', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.plantMachinery, name: 'Plant & Machinery', group: 'Fixed Assets', kind: 'fixed_asset', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.furniture, name: 'Furniture & Fittings', group: 'Fixed Assets', kind: 'fixed_asset', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.computers, name: 'Computers', group: 'Fixed Assets', kind: 'fixed_asset', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.vehicles, name: 'Vehicles', group: 'Fixed Assets', kind: 'fixed_asset', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.officeEquipment, name: 'Office Equipment', group: 'Fixed Assets', kind: 'fixed_asset', isSystem: true },
  // An asset account that runs the other way: cost stays visible, and what has
  // been written off it is shown against it rather than netted out of sight.
  { code: SYSTEM_ACCOUNT_CODES.accumulatedDepreciation, name: 'Accumulated Depreciation', group: 'Fixed Assets', kind: 'general', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.intangibles, name: 'Software & Intangibles', group: 'Intangible Assets', kind: 'fixed_asset', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.accumulatedAmortisation, name: 'Accumulated Amortisation', group: 'Intangible Assets', kind: 'general', isSystem: true },

  { code: SYSTEM_ACCOUNT_CODES.payable, name: 'Sundry Creditors', group: 'Trade Payables', kind: 'party', isSystem: true },

  // Output tax — what has been collected and is owed to the government.
  { code: SYSTEM_ACCOUNT_CODES.cgstOutput, name: 'CGST Payable', group: 'Duties & Taxes (Output)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.sgstOutput, name: 'SGST Payable', group: 'Duties & Taxes (Output)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.igstOutput, name: 'IGST Payable', group: 'Duties & Taxes (Output)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.cessOutput, name: 'Cess Payable', group: 'Duties & Taxes (Output)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.tdsPayable, name: 'TDS Payable', group: 'Duties & Taxes (Output)', kind: 'tax', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.tcsPayable, name: 'TCS Payable', group: 'Duties & Taxes (Output)', kind: 'tax', isSystem: true },

  { code: SYSTEM_ACCOUNT_CODES.capital, name: 'Capital Account', group: 'Capital', kind: 'general', isSystem: true },
  { code: '3100', name: 'Retained Earnings', group: 'Reserves & Surplus', kind: 'retained', isSystem: true },

  { code: SYSTEM_ACCOUNT_CODES.sales, name: 'Sales', group: 'Revenue', kind: 'general', isSystem: true },
  { code: '4100', name: 'Sales Returns', group: 'Revenue', kind: 'general', isSystem: true },
  { code: '4500', name: 'Discount Received', group: 'Other Income', kind: 'general', isSystem: false },
  { code: SYSTEM_ACCOUNT_CODES.profitOnAssetSale, name: 'Profit on Sale of Assets', group: 'Other Income', kind: 'general', isSystem: true },

  { code: SYSTEM_ACCOUNT_CODES.purchases, name: 'Purchases', group: 'Direct Expenses', kind: 'general', isSystem: true },
  { code: '5100', name: 'Purchase Returns', group: 'Direct Expenses', kind: 'general', isSystem: true },
  { code: '5200', name: 'Freight & Carriage', group: 'Direct Expenses', kind: 'general', isSystem: false },

  { code: '6000', name: 'Salaries & Wages', group: 'Indirect Expenses', kind: 'general', isSystem: false },
  { code: '6100', name: 'Rent', group: 'Indirect Expenses', kind: 'general', isSystem: false },
  { code: '6200', name: 'Professional Fees', group: 'Indirect Expenses', kind: 'general', isSystem: false },
  { code: '6300', name: 'Bank Charges', group: 'Indirect Expenses', kind: 'general', isSystem: false },
  { code: '6400', name: 'Office & Administration', group: 'Indirect Expenses', kind: 'general', isSystem: false },

  { code: SYSTEM_ACCOUNT_CODES.depreciation, name: 'Depreciation', group: 'Depreciation & Amortisation', kind: 'general', isSystem: true },
  { code: SYSTEM_ACCOUNT_CODES.lossOnAssetSale, name: 'Loss on Sale of Assets', group: 'Indirect Expenses', kind: 'general', isSystem: true },

  // Rounding differences land here so the journal still balances to the paisa.
  { code: SYSTEM_ACCOUNT_CODES.roundOff, name: 'Round Off', group: 'Indirect Expenses', kind: 'round_off', isSystem: true },
];
