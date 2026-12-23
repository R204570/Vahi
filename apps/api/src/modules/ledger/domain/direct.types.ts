import {
  directPostingIssues,
  directPostings,
  type VoucherTypeDefinition,
} from '../../../kernel/registry/voucher-type.registry.js';

/**
 * The two entries that belong to no document: a journal, and the balances a
 * business arrives with. They live in the ledger because every other module may
 * need to write one and none of them owns the idea.
 */
export const journalType: VoucherTypeDefinition = {
  id: 'journal',
  module: 'ledger',
  label: 'Journal',
  numbering: { defaultPrefix: 'JV/', padding: 4, resetPolicy: 'fy' },
  taxProfile: 'none',
  requiresParty: false,
  movesStock: false,
  gstBearing: false,
  partyDirection: 0,
  validate: directPostingIssues,
  toPostings: (context) => directPostings(context.draft),
};

export const openingBalanceType: VoucherTypeDefinition = {
  ...journalType,
  id: 'opening_balance',
  label: 'Opening balance',
  numbering: { defaultPrefix: 'OB/', padding: 4, resetPolicy: 'fy' },
};
