import {
  directPostingIssues,
  directPostings,
  type VoucherTypeDefinition,
} from '../../../kernel/registry/voucher-type.registry.js';

/** One entry for the whole run, so undoing it is one entry too (F13 AC3). */
export const depreciationType: VoucherTypeDefinition = {
  id: 'depreciation',
  module: 'assets',
  label: 'Depreciation',
  numbering: { defaultPrefix: 'DP/', padding: 4, resetPolicy: 'fy' },
  taxProfile: 'none',
  requiresParty: false,
  movesStock: false,
  gstBearing: false,
  partyDirection: 0,
  validate: directPostingIssues,
  toPostings: (context) => directPostings(context.draft),
};
