import { Money } from '@vahi/contracts';
import type {
  PostingContext,
  PostingInstruction,
  ValidationIssue,
  VoucherDraft,
  VoucherTypeDefinition,
} from '../../../kernel/registry/voucher-type.registry.js';

/**
 * Receipts and payments — money actually moving.
 *
 * These are the simplest documents in the system and the ones that make the
 * rest mean anything: until something settles an invoice, every invoice ever
 * raised is outstanding, receivables only grow, and the cash position is
 * fiction.
 *
 * Two properties set them apart from invoices and bills:
 *
 * 1. **No tax.** GST is charged on supply, not on payment. A receipt that
 *    computed tax would double-count it against the invoice that already did.
 *    Hence `taxProfile: 'none'`.
 *
 * 2. **Allocation is separate.** The posting here is complete on its own — the
 *    bank is debited and the customer credited whatever this money is later
 *    applied to. Which invoices it clears is recorded in `ledger.allocations`
 *    and can be changed afterwards without touching the journal. That is the
 *    whole reason re-applying a receipt is not a ledger correction.
 */

/** The bank or cash account is carried as the draft's single posting. */
function bankAccountOf(draft: VoucherDraft): string | null {
  return draft.postings?.[0]?.accountId ?? null;
}

function amountOf(draft: VoucherDraft): Money {
  const posting = draft.postings?.[0];
  if (!posting) return Money.zero();
  return Money.of(posting.debit ?? posting.credit ?? '0');
}

function validate(draft: VoucherDraft, side: 'from' | 'to'): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!draft.partyId) {
    issues.push({
      path: 'partyId',
      message:
        side === 'from'
          ? 'Choose the customer this money came from.'
          : 'Choose the supplier this money went to.',
    });
  }

  if (!bankAccountOf(draft)) {
    issues.push({
      path: 'bankAccountId',
      message: 'Choose the bank or cash account the money moved through.',
    });
  }

  const amount = amountOf(draft);
  if (amount.isZero() || amount.isNegative()) {
    issues.push({ path: 'amount', message: 'Enter an amount greater than zero.' });
  }

  return issues;
}

/**
 * Two lines, always.
 *
 * A receipt debits the bank and credits the customer; a payment does the
 * reverse. There is no tax leg and no round-off: the money that arrived is the
 * money that arrived, and inventing a rounding difference on a bank movement
 * would put the ledger at odds with the statement.
 */
function settlementPostings(
  context: PostingContext,
  direction: 'in' | 'out',
): PostingInstruction[] {
  const { draft, accounts } = context;

  const bank = bankAccountOf(draft) ?? accounts.cash;
  const party = accounts.partyAccountId ?? (direction === 'in' ? accounts.receivable : accounts.payable);
  const amount = amountOf(draft);

  return direction === 'in'
    ? [
        { accountId: bank, amount, side: 'debit', narration: draft.narration ?? null },
        { accountId: party, partyId: draft.partyId ?? null, amount, side: 'credit' },
      ]
    : [
        { accountId: party, partyId: draft.partyId ?? null, amount, side: 'debit' },
        { accountId: bank, amount, side: 'credit', narration: draft.narration ?? null },
      ];
}

export const receiptType: VoucherTypeDefinition = {
  id: 'receipt',
  module: 'payments',
  label: 'Receipt',
  numbering: { defaultPrefix: 'RC/', padding: 4, resetPolicy: 'fy' },
  // GST is charged on supply, not on payment.
  taxProfile: 'none',
  requiresParty: true,
  movesStock: false,
  gstBearing: false,
  partyDirection: -1,

  validate: (draft) => validate(draft, 'from'),
  toPostings: (context) => settlementPostings(context, 'in'),
};

export const paymentType: VoucherTypeDefinition = {
  id: 'payment',
  module: 'payments',
  label: 'Payment',
  numbering: { defaultPrefix: 'PY/', padding: 4, resetPolicy: 'fy' },
  taxProfile: 'none',
  requiresParty: true,
  movesStock: false,
  gstBearing: false,
  partyDirection: 1,

  validate: (draft) => validate(draft, 'to'),
  toPostings: (context) => settlementPostings(context, 'out'),
};

/**
 * A contra: money between two of your own accounts — cash banked, or a transfer
 * between banks. No party, because nobody else is involved.
 */
export const contraType: VoucherTypeDefinition = {
  id: 'contra',
  module: 'payments',
  label: 'Contra',
  numbering: { defaultPrefix: 'CN/', padding: 4, resetPolicy: 'fy' },
  taxProfile: 'none',
  requiresParty: false,
  movesStock: false,
  gstBearing: false,
  partyDirection: 0,

  validate(draft) {
    const issues: ValidationIssue[] = [];
    const postings = draft.postings ?? [];

    if (postings.length !== 2) {
      issues.push({
        path: 'postings',
        message: 'A contra moves money between exactly two of your own accounts.',
      });
      return issues;
    }

    const from = postings.find((p) => p.credit && Number(p.credit) > 0);
    const to = postings.find((p) => p.debit && Number(p.debit) > 0);

    if (!from || !to) {
      issues.push({ path: 'postings', message: 'Name the account money left and the one it reached.' });
    } else if (from.accountId === to.accountId) {
      // Otherwise the journal balances perfectly and records nothing at all.
      issues.push({ path: 'postings', message: 'The two accounts must be different.' });
    }

    return issues;
  },

  toPostings(context) {
    return (context.draft.postings ?? []).map((posting) => ({
      accountId: posting.accountId,
      amount: Money.of(posting.debit ?? posting.credit ?? '0'),
      side: (posting.debit && Number(posting.debit) > 0 ? 'debit' : 'credit') as 'debit' | 'credit',
      narration: posting.narration ?? context.draft.narration ?? null,
    }));
  },
};
