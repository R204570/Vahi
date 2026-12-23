export type SettlementKind = 'receipt' | 'payment';

/**
 * The two directions money moves, in words.
 *
 * Receipts and payments are the same task seen from opposite sides, so they
 * share one screen and differ only here. Two copies of the screen would drift,
 * and the drift would be in how money gets applied.
 */
export const DIRECTIONS = {
  receipt: {
    path: '/app/receipts',
    partyRole: 'customer',
    title: 'Receipts',
    subtitle: 'Money in, and what it cleared',
    partyHeader: 'Customer',
    emptyTitle: 'Nothing received yet',
    emptyBody:
      'Until a receipt clears an invoice, every invoice raised is still outstanding and the cash position is not real.',
    newTitle: 'Record a receipt',
    newSubtitle: 'Money in, and the invoices it clears',
    post: 'Post receipt',
    partyLabel: 'Received from',
    partyPlaceholder: 'Choose a customer…',
    chooseParty: 'Choose the customer this money came from.',
    accountLabel: 'Into',
    accountHint: 'The bank or cash account the money reached.',
    chooseAccount: 'Choose the account the money went into.',
    referenceHint: 'Cheque number, UTR, or however it arrived.',
    outstandingLabel: 'Outstanding · applied oldest first',
    nothingOutstanding: 'Nothing outstanding for this customer.',
    moved: 'Received',
    onAccountNote:
      'Money on account is received and not yet attributed to an invoice. It can be applied at any time without touching the ledger.',
  },
  payment: {
    path: '/app/payments',
    partyRole: 'supplier',
    title: 'Payments',
    subtitle: 'Money out, and the bills it cleared',
    partyHeader: 'Supplier',
    emptyTitle: 'Nothing paid yet',
    emptyBody:
      'Until a payment clears a bill, every bill recorded still shows as owed to the supplier.',
    newTitle: 'Record a payment',
    newSubtitle: 'Money out, and the bills it clears',
    post: 'Post payment',
    partyLabel: 'Paid to',
    partyPlaceholder: 'Choose a supplier…',
    chooseParty: 'Choose the supplier this money went to.',
    accountLabel: 'From',
    accountHint: 'The bank or cash account the money left.',
    chooseAccount: 'Choose the account the money came out of.',
    referenceHint: 'Cheque number, UTR, or however it was sent.',
    outstandingLabel: 'Bills owed · applied oldest first',
    nothingOutstanding: 'Nothing owed to this supplier.',
    moved: 'Paid',
    onAccountNote:
      'This is an advance: paid, and not yet attributed to a bill. It can be applied at any time without touching the ledger.',
  },
} as const satisfies Record<SettlementKind, Record<string, string>>;
