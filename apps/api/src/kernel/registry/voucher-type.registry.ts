import { Injectable } from '@nestjs/common';
import type { Money, TaxComponent, VoucherKind } from '@vahi/contracts';
import { Registry, type RegistryEntry } from './registry.js';

/**
 * TR-3.2.2 — adding a voucher type must require implementing this interface and
 * one registration line, with **no change to the posting engine**.
 *
 * The engine below never asks "is this an invoice?". It asks the type to
 * validate itself and to describe its own postings, then handles numbering,
 * balance and persistence identically for all of them. That is what makes a new
 * document type a half-day's work instead of a release.
 */

/** A draft, before it has a number or a journal. */
export interface VoucherDraft {
  readonly kind: VoucherKind | string;
  readonly companyId: string;
  readonly branchId?: string | null;
  readonly financialYearId: string;
  readonly voucherDate: string;
  readonly dueDate?: string | null;
  readonly partyId?: string | null;
  readonly gstRegistrationId?: string | null;
  readonly placeOfSupply?: string | null;
  readonly isReverseCharge?: boolean;
  readonly isExport?: boolean;
  readonly exportType?: 'with_lut' | 'with_payment' | null;
  readonly currency?: string;
  readonly exchangeRate?: string;
  readonly reference?: string | null;
  readonly narration?: string | null;
  readonly internalNote?: string | null;
  readonly lines: readonly VoucherDraftLine[];
  /** Direct journal postings, for kinds that do not itemise (journal, contra). */
  readonly postings?: readonly DraftPosting[];
  readonly supersedesId?: string | null;
  readonly reversalOfId?: string | null;
}

export interface VoucherDraftLine {
  readonly lineNo: number;
  readonly itemId?: string | null;
  readonly description: string;
  readonly hsnCode?: string | null;
  readonly uqc?: string | null;
  readonly quantity: string;
  readonly rate: string;
  readonly discountPct?: string;
  readonly discountAmount?: string;
  readonly gstRate?: string;
  readonly godownId?: string | null;
  readonly costCentreId?: string | null;
  readonly ledgerAccountId?: string | null;
}

export interface DraftPosting {
  readonly accountId: string;
  readonly partyId?: string | null;
  readonly costCentreId?: string | null;
  readonly debit?: string;
  readonly credit?: string;
  readonly narration?: string | null;
}

export interface ValidationIssue {
  readonly path: string;
  readonly message: string;
}

/** What a voucher type produces: one side of a double entry, in order. */
export interface PostingInstruction {
  readonly accountId: string;
  readonly partyId?: string | null;
  readonly costCentreId?: string | null;
  readonly amount: Money;
  readonly side: 'debit' | 'credit';
  readonly narration?: string | null;
}

/** Accounts the engine resolves once per company and hands to every type. */
export interface PostingAccounts {
  readonly receivable: string;
  readonly payable: string;
  readonly sales: string;
  readonly purchases: string;
  readonly cash: string;
  readonly roundOff: string;
  readonly taxOutput: Readonly<Record<TaxComponent, string>>;
  readonly taxInput: Readonly<Record<TaxComponent, string>>;
  /** A party's own control account, when the draft names a party. */
  readonly partyAccountId: string | null;
  resolve(code: string): string;
}

export interface ComputedTax {
  readonly lineNo: number;
  readonly taxableValue: Money;
  readonly components: ReadonlyArray<{
    readonly component: TaxComponent;
    readonly rate: string;
    readonly amount: Money;
    readonly accountId: string;
  }>;
}

export interface PostingContext {
  readonly draft: VoucherDraft;
  readonly accounts: PostingAccounts;
  readonly taxes: readonly ComputedTax[];
  readonly subtotal: Money;
  readonly discountTotal: Money;
  readonly taxTotal: Money;
  readonly cessTotal: Money;
  readonly roundOff: Money;
  readonly grandTotal: Money;
}

export interface VoucherTypeDefinition extends RegistryEntry {
  readonly id: VoucherKind | string;
  readonly label: string;
  /** Which numbering series this kind draws from, and how it looks. */
  readonly numbering: {
    readonly defaultPrefix: string;
    readonly padding: number;
    readonly resetPolicy: 'fy' | 'never' | 'monthly';
  };
  /** Drives tax computation: outward supply, inward supply, or neither. */
  readonly taxProfile: 'outward' | 'inward' | 'none';
  readonly requiresParty: boolean;
  readonly movesStock: boolean;
  /** Whether the document contributes to GST returns. */
  readonly gstBearing: boolean;
  /** Sign of the party balance effect: +1 increases receivable, -1 decreases. */
  readonly partyDirection: 1 | -1 | 0;

  validate(draft: VoucherDraft): readonly ValidationIssue[];
  toPostings(context: PostingContext): readonly PostingInstruction[];
}

@Injectable()
export class VoucherTypeRegistry extends Registry<VoucherTypeDefinition> {
  constructor() {
    super('VoucherType');
  }
}
