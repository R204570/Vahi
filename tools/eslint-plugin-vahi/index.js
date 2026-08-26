'use strict';
/**
 * Local ESLint rules that make Vahi's binding constraints mechanical rather than
 * aspirational. Each rule maps to a numbered requirement in technical_req.md.
 */
module.exports = {
  rules: {
    'module-boundaries': require('./rules/module-boundaries'),
    'pure-domain': require('./rules/pure-domain'),
    'no-raw-design-values': require('./rules/no-raw-design-values'),
    'no-role-checks': require('./rules/no-role-checks'),
    'no-float-money': require('./rules/no-float-money'),
  },
};
