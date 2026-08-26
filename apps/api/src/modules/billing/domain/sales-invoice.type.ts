import { Money } from '@vahi/contracts';
import type {
  PostingContext,
  PostingInstruction,
  ValidationIssue,
  VoucherDraft,
  VoucherTypeDefinition,
} from '../../../kernel/registry/voucher-type.registry.js';

/**
 * The tax invoice, as a registry entry.
 *
 * Everything specific to an invoice lives here: that it needs a customer, that
 * quantities must be positive, that a registered customer needs a place of
 * supply, and that it debits the customer and credits sales and the tax
 * accounts. The posting engine contains none of it.
 *
 * Adding the next document type means writing a file like this one and a single
 * registration line — with no change to the engine (TR-3.2.2).
 */

function validateLines(draft: VoucherDraft): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (draft.lines.length === 0) {
    issues.push({ path: 'lines', message: 'An invoice needs at least one line.' });
  }

  draft.lines.forEach((line, index) => {
    const path = `lines.${index}`;
    if (Money.of(line.quantity).isNegative() || Money.of(line.quantity).isZero()) {
      issues.push({ path: `${path}.quantity`, message: 'Quantity must be more than zero.' });
    }
    if (Money.of(line.rate).isNegative()) {
      issues.push({
        path: `${path}.rate`,
        message: 'Rate cannot be negative. To reduce a bill, raise a credit note instead.',
      });
    }
    if (!line.description?.trim()) {
      issues.push({ path: `${path}.description`, message: 'Describe what is being supplied.' });
    }
    const discount = line.discountPct ? Number(line.discountPct) : 0;
    if (discount < 0 || discount > 100) {
      issues.push({ path: `${path}.discountPct`, message: 'A discount runs from 0 to 100 percent.' });
    }
  });

  return issues;
}

/**
 * The shared posting shape for outward supplies.
 *
 * Debit the customer with the full amount they owe; credit sales with the
 * taxable value, each tax account with its own component, and round-off with
 * the difference. Sign flips for a credit note, which is the only thing that
 * separates the two.
 */
function outwardPostings(context: PostingContext, direction: 1 | -1): PostingInstruction[] {
  const { accounts, taxes } = context;
  const postings: PostingInstruction[] = [];

  const partyAccount = accounts.partyAccountId ?? accounts.receivable;
  const customerSide = direction === 1 ? 'debit' : 'credit';
  const incomeSide = direction === 1 ? 'credit' : 'debit';

  postings.push({
    accountId: partyAccount,
    partyId: context.draft.partyId ?? null,
    amount: context.grandTotal,
    side: customerSide,
    narration: context.draft.narration ?? null,
  });

  const taxableTotal = Money.sum(taxes.map((t) => t.taxableValue));
  if (!taxableTotal.isZero()) {
    postings.push({ accountId: accounts.sales, amount: taxableTotal, side: incomeSide });
  }

  // One posting per tax account, summed across lines — an accountant reconciles
  // the CGST account as a whole, not line by line.
  const byAccount = new Map<string, Money>();
  for (const line of taxes) {
    for (const component of line.components) {
      if (component.amount.isZero()) continue;
      const running = byAccount.get(component.accountId) ?? Money.zero();
      byAccount.set(component.accountId, running.plus(component.amount));
    }
  }
  for (const [accountId, amount] of byAccount) {
    postings.push({ accountId, amount, side: incomeSide });
  }

  if (!context.roundOff.isZero()) {
    // A positive round-off increases what the customer pays, so it is income.
    const roundOffPositive = context.roundOff.isPositive();
    postings.push({
      accountId: accounts.roundOff,
      amount: context.roundOff.abs(),
      side: roundOffPositive === (direction === 1) ? 'credit' : 'debit',
      narration: 'Rounding',
    });
  }

  return postings;
}

export const salesInvoiceType: VoucherTypeDefinition = {
  id: 'sales_invoice',
  module: 'billing',
  label: 'Tax invoice',
  numbering: { defaultPrefix: 'INV/', padding: 4, resetPolicy: 'fy' },
  taxProfile: 'outward',
  requiresParty: true,
  movesStock: true,
  gstBearing: true,
  partyDirection: 1,

  validate(draft) {
    const issues = validateLines(draft);

    if (!draft.partyId) {
      issues.push({ path: 'partyId', message: 'Choose the customer this invoice is for.' });
    }
    if (!draft.placeOfSupply && !draft.isExport) {
      issues.push({
        path: 'placeOfSupply',
        message: 'Place of supply decides whether this is CGST/SGST or IGST, so it is required.',
      });
    }
    if (draft.isExport && !draft.exportType) {
      issues.push({
        path: 'exportType',
        message: 'Say whether this export is under LUT or with payment of tax.',
      });
    }
    return issues;
  },

  toPostings(context) {
    return outwardPostings(context, 1);
  },
};

export const creditNoteType: VoucherTypeDefinition = {
  id: 'credit_note',
  module: 'billing',
  label: 'Credit note',
  numbering: { defaultPrefix: 'CN/', padding: 4, resetPolicy: 'fy' },
  taxProfile: 'outward',
  requiresParty: true,
  movesStock: true,
  gstBearing: true,
  partyDirection: -1,

  validate(draft) {
    const issues = validateLines(draft);
    if (!draft.partyId) {
      issues.push({ path: 'partyId', message: 'Choose the customer this credit note is for.' });
    }
    // TR-4.1.4 — a correction references what it corrects, so the original stays
    // traceable rather than quietly disappearing.
    if (!draft.supersedesId && !draft.reversalOfId) {
      issues.push({
        path: 'supersedesId',
        message: 'Link this credit note to the invoice it adjusts.',
      });
    }
    return issues;
  },

  toPostings(context) {
    return outwardPostings(context, -1);
  },
};

export const billOfSupplyType: VoucherTypeDefinition = {
  ...salesInvoiceType,
  id: 'bill_of_supply',
  label: 'Bill of supply',
  numbering: { defaultPrefix: 'BOS/', padding: 4, resetPolicy: 'fy' },
  // A composition dealer or an exempt supply charges no GST, so there is no tax
  // to compute and none to post.
  taxProfile: 'none',
  gstBearing: false,

  validate(draft) {
    const issues = validateLines(draft);
    if (!draft.partyId) {
      issues.push({ path: 'partyId', message: 'Choose the customer this bill is for.' });
    }
    return issues;
  },
};
