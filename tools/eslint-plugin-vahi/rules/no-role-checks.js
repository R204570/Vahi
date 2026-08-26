'use strict';

/**
 * SEC-2.2 — authorisation is evaluated by the central policy engine. Ad-hoc
 * `if (user.role === 'owner')` checks are prohibited: they drift, they are
 * invisible to the permission registry, and they cannot be audited.
 *
 * The rule matches on the *object* as well as the property, because "role" is
 * an overloaded word. A party's role (customer / supplier / both) and an item's
 * type are ordinary domain data; only a role read off a principal is an
 * authorisation decision. Flagging `input.role === 'supplier'` in the party
 * master taught nobody anything and trained people to add disable comments,
 * which is worse than not having the rule.
 */
const PRINCIPAL_OBJECTS =
  /^(principal|user|currentUser|actor|member|membership|session|auth|identity|me|viewer|account)$/i;

const ROLE_PROPERTIES = /^(role|roles|roleKey|userRole|user_role)$/;

/** Role keys from database.md §4.1 — a comparison against one of these is authorisation. */
const SYSTEM_ROLE_KEYS = new Set([
  'owner',
  'accountant',
  'billing_operator',
  'auditor',
  'practice_partner',
  'admin',
  'superadmin',
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'SEC-2.2 no ad-hoc role comparisons; use the policy engine' },
    schema: [],
    messages: {
      adhoc:
        'SEC-2.2 violation: ad-hoc role check on `{{expr}}`. Ask the policy engine ' +
        '(ability.can(action, subject)) instead — an inline role comparison is invisible ' +
        'to the permission registry and cannot be audited.',
    },
  },
  create(context) {
    const file = (context.filename ?? context.getFilename()).replace(/\\/g, '/');
    // The policy engine is the one place allowed to reason about roles.
    if (/\/modules\/authorization\//.test(file)) return {};

    const objectName = (node) => {
      if (!node) return '';
      if (node.type === 'Identifier') return node.name;
      if (node.type === 'MemberExpression') return objectName(node.property) || objectName(node.object);
      if (node.type === 'ThisExpression') return 'this';
      return '';
    };

    const check = (node, member, literal) => {
      if (member.type !== 'MemberExpression') return;

      const property = member.property && (member.property.name ?? member.property.value);
      if (typeof property !== 'string' || !ROLE_PROPERTIES.test(property)) return;

      const owner = objectName(member.object);
      const value = typeof literal?.value === 'string' ? literal.value : '';

      // Flag when the thing being read is a principal, or when the value being
      // compared is a known system role — either is an authorisation decision.
      if (!PRINCIPAL_OBJECTS.test(owner) && !SYSTEM_ROLE_KEYS.has(value)) return;

      context.report({
        node,
        messageId: 'adhoc',
        data: { expr: `${owner}.${property}` },
      });
    };

    return {
      BinaryExpression(node) {
        if (node.operator !== '===' && node.operator !== '!==') return;
        if (node.right.type === 'Literal') check(node, node.left, node.right);
        else if (node.left.type === 'Literal') check(node, node.right, node.left);
      },

      // `['owner', 'accountant'].includes(principal.role)` is the same decision
      // wearing a different hat.
      CallExpression(node) {
        const callee = node.callee;
        if (callee?.type !== 'MemberExpression') return;
        if ((callee.property?.name ?? '') !== 'includes') return;
        const arg = node.arguments[0];
        if (!arg || arg.type !== 'MemberExpression') return;

        const property = arg.property && (arg.property.name ?? arg.property.value);
        if (typeof property !== 'string' || !ROLE_PROPERTIES.test(property)) return;
        if (!PRINCIPAL_OBJECTS.test(objectName(arg.object))) return;

        context.report({
          node,
          messageId: 'adhoc',
          data: { expr: `${objectName(arg.object)}.${property}` },
        });
      },
    };
  },
};
