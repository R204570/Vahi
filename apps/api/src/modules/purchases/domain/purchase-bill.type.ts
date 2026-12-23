import { Money, type TaxComponent } from '@vahi/contracts';
import type {
  PostingContext,
  PostingInstruction,
  ValidationIssue,
  VoucherDraft,
  VoucherTypeDefinition,
} from '../../../kernel/registry/voucher-type.registry.js';

/**
 * Purchase bills, and the input tax credit they carry.
 *
 * The mirror of a sales invoice in shape, and not at all in meaning. Two
 * differences drive everything here:
 *
 * 1. **The number is theirs, not ours.** A sales invoice carries a number we
 *    allocate gaplessly because Rule 46 requires it. A purchase bill carries
 *    the supplier's number in `reference`; our own series is internal, for
 *    finding the document again. A supplier's numbering is not our problem and
 *    must never be validated as though it were.
 *
 * 2. **The tax is an asset, not a liability.** GST paid on an inward supply is
 *    input credit — money the government owes back — so it debits the input
 *    accounts rather than crediting the output ones. Getting this backwards
 *    would not merely mis-state the balance sheet; it would double the GST
 *    liability in the return.
 */

function validateLines(draft: VoucherDraft): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (draft.lines.length === 0) {
    issues.push({ path: 'lines', message: 'A bill needs at least one line.' });
  }

  draft.lines.forEach((line, index) => {
    const path = `lines.${index}`;
    if (Money.of(line.quantity).isZero() || Money.of(line.quantity).isNegative()) {
      issues.push({ path: `${path}.quantity`, message: 'Quantity must be more than zero.' });
    }
    if (Money.of(line.rate).isNegative()) {
      issues.push({
        path: `${path}.rate`,
        message: 'Rate cannot be negative. To reduce a bill, raise a debit note instead.',
      });
    }
    if (!line.description?.trim()) {
      issues.push({ path: `${path}.description`, message: 'Describe what was supplied.' });
    }
  });

  return issues;
}

/** Tax summed per component, so one posting per account rather than per line. */
function taxByComponent(context: PostingContext): Map<TaxComponent, Money> {
  const totals = new Map<TaxComponent, Money>();
  for (const line of context.taxes) {
    for (const component of line.components) {
      if (component.amount.isZero()) continue;
      const running = totals.get(component.component);
      totals.set(component.component, running ? running.plus(component.amount) : component.amount);
    }
  }
  return totals;
}

/** Amounts summed per account, in the order the accounts first appear. */
function byAccount(entries: ReadonlyArray<readonly [string, Money]>): Map<string, Money> {
  const totals = new Map<string, Money>();
  for (const [accountId, amount] of entries) {
    if (amount.isZero()) continue;
    totals.set(accountId, totals.get(accountId)?.plus(amount) ?? amount);
  }
  return totals;
}

function inwardPostings(context: PostingContext, direction: 1 | -1): PostingInstruction[] {
  const { accounts, draft } = context;
  const postings: PostingInstruction[] = [];

  const supplierAccount = accounts.partyAccountId ?? accounts.payable;
  const reverseCharge = draft.isReverseCharge === true;

  const taxable = Money.sum(context.taxes.map((t) => t.taxableValue));
  const taxTotal = Money.sum([...taxByComponent(context).values()]);

  // On a purchase the supplier is credited; on a return, debited.
  const supplierSide = direction === 1 ? 'credit' : 'debit';
  const expenseSide = direction === 1 ? 'debit' : 'credit';

  /**
   * Under reverse charge the supplier charges no tax at all, so what they are
   * owed is the taxable value alone. The tax does not disappear — it moves to
   * us, and is handled below.
   */
  const owedToSupplier = reverseCharge ? taxable : context.grandTotal;

  postings.push({
    accountId: supplierAccount,
    partyId: draft.partyId ?? null,
    amount: owedToSupplier,
    side: supplierSide,
    narration: draft.narration ?? null,
  });

  /**
   * What was bought, and the credit on it.
   *
   * A line may name its own account — rent, a laptop — and is Purchases when it
   * does not. The engine has already decided where each line's tax belongs: the
   * input accounts, or, where credit is withheld, the same account as the line.
   * Summing both by account puts blocked GST into the cost without a second rule.
   */
  const lineAccounts = new Map(draft.lines.map((line) => [line.lineNo, line.ledgerAccountId]));
  const debits = byAccount([
    ...context.taxes.map(
      (t) => [lineAccounts.get(t.lineNo) ?? accounts.purchases, t.taxableValue] as const,
    ),
    ...context.taxes.flatMap((t) => t.components.map((c) => [c.accountId, c.amount] as const)),
  ]);
  for (const [accountId, amount] of debits) {
    postings.push({ accountId, amount, side: expenseSide });
  }

  /**
   * Reverse charge, the half people forget.
   *
   * The recipient owes the tax the supplier did not charge, *and* may claim it
   * back as input credit. Both legs must appear: booking only the credit
   * understates the liability and the return will not reconcile; booking only
   * the liability loses the customer money they were entitled to.
   *
   * In cash terms the two net to nothing. In the books and in GSTR-3B they are
   * two separate figures, and the department reads both.
   */
  if (reverseCharge && !taxTotal.isZero()) {
    for (const [component, amount] of taxByComponent(context)) {
      postings.push({
        accountId: accounts.taxOutput[component],
        amount,
        side: direction === 1 ? 'credit' : 'debit',
        narration: 'Reverse charge liability',
      });
    }
  }

  if (!context.roundOff.isZero()) {
    // A positive round-off increases what is owed, so it is an expense here —
    // the opposite sense to a sales invoice.
    const roundOffPositive = context.roundOff.isPositive();
    postings.push({
      accountId: accounts.roundOff,
      amount: context.roundOff.abs(),
      side: roundOffPositive === (direction === 1) ? 'debit' : 'credit',
      narration: 'Rounding',
    });
  }

  return postings;
}

export const purchaseBillType: VoucherTypeDefinition = {
  id: 'purchase_bill',
  module: 'purchases',
  label: 'Purchase bill',
  // Internal only. The supplier's number lives in `reference`.
  numbering: { defaultPrefix: 'PB/', padding: 4, resetPolicy: 'fy' },
  taxProfile: 'inward',
  requiresParty: true,
  movesStock: true,
  gstBearing: true,
  partyDirection: -1,

  validate(draft) {
    const issues = validateLines(draft);

    if (!draft.partyId) {
      issues.push({ path: 'partyId', message: 'Choose the supplier this bill is from.' });
    }

    /**
     * The supplier's own bill number is required, and it is the field that
     * matters most on this document: GSTR-2B matches on it. Without it the
     * bill cannot be reconciled against what the supplier filed, and the input
     * credit is the customer's to lose.
     */
    if (!draft.reference?.trim()) {
      issues.push({
        path: 'reference',
        message:
          "Enter the supplier's bill number. GSTR-2B matches on it, and without it this " +
          'purchase cannot be reconciled against what they filed.',
      });
    }

    if (!draft.placeOfSupply) {
      issues.push({
        path: 'placeOfSupply',
        message: 'Place of supply decides whether this is CGST/SGST or IGST credit.',
      });
    }

    return issues;
  },

  toPostings(context) {
    return inwardPostings(context, 1);
  },
};

export const purchaseReturnType: VoucherTypeDefinition = {
  ...purchaseBillType,
  id: 'purchase_return',
  label: 'Purchase return',
  numbering: { defaultPrefix: 'PR/', padding: 4, resetPolicy: 'fy' },
  partyDirection: 1,

  validate(draft) {
    const issues = validateLines(draft);
    if (!draft.partyId) {
      issues.push({ path: 'partyId', message: 'Choose the supplier this return is to.' });
    }
    // A return reverses input credit already claimed, so it has to name what it
    // reverses — otherwise the reversal cannot be traced at assessment.
    if (!draft.supersedesId && !draft.reversalOfId) {
      issues.push({
        path: 'supersedesId',
        message: 'Link this return to the bill it reverses.',
      });
    }
    return issues;
  },

  toPostings(context) {
    return inwardPostings(context, -1);
  },
};

export const debitNoteType: VoucherTypeDefinition = {
  ...purchaseReturnType,
  id: 'debit_note',
  label: 'Debit note',
  numbering: { defaultPrefix: 'DN/', padding: 4, resetPolicy: 'fy' },
};
