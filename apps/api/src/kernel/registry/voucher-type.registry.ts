import { Injectable } from '@nestjs/common';
import { Money, type TaxComponent, type VoucherKind } from '@vahi/contracts';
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
  /**
   * False where the law withholds input credit — a motor car, say. The tax is
   * then part of what the purchase cost. Defaults to true; inward kinds only.
   */
  readonly itcEligible?: boolean;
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

/**
 * For kinds whose journal *is* the draft — a journal, an opening entry, a
 * depreciation charge. Nothing is computed, so nothing can be computed wrongly.
 */
export function directPostings(draft: VoucherDraft): PostingInstruction[] {
  return (draft.postings ?? []).map((posting) => {
    const debit = Money.of(posting.debit ?? '0');
    const isDebit = !debit.isZero();
    return {
      accountId: posting.accountId,
      partyId: posting.partyId ?? null,
      costCentreId: posting.costCentreId ?? null,
      amount: isDebit ? debit : Money.of(posting.credit ?? '0'),
      side: isDebit ? 'debit' : 'credit',
      narration: posting.narration ?? draft.narration ?? null,
    };
  });
}

/** The rules every direct journal shares, whoever wrote it. */
export function directPostingIssues(draft: VoucherDraft): ValidationIssue[] {
  const postings = draft.postings ?? [];
  const issues: ValidationIssue[] = [];

  if (postings.length < 2) {
    issues.push({ path: 'postings', message: 'An entry needs at least two sides.' });
  }
  postings.forEach((posting, index) => {
    const debit = Money.of(posting.debit ?? '0');
    const credit = Money.of(posting.credit ?? '0');
    if (debit.isNegative() || credit.isNegative()) {
      issues.push({ path: `postings.${index}`, message: 'Use the other side instead of a minus.' });
    } else if (debit.isZero() === credit.isZero()) {
      issues.push({ path: `postings.${index}`, message: 'Each line is either a debit or a credit.' });
    }
  });
  return issues;
}

@Injectable()
export class VoucherTypeRegistry extends Registry<VoucherTypeDefinition> {
  constructor() {
    super('VoucherType');
  }
}
