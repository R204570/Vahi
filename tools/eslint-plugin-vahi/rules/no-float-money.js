'use strict';

/**
 * technical_req.md §1 — floating point MUST NOT be used for money anywhere, at
 * any layer, including the browser. Flags arithmetic operators applied to
 * identifiers whose name says "money".
 */
const MONEYISH =
  /(amount|total|price|debit|credit|balance|tax|cess|discount|subtotal|grandTotal|roundOff|taxableValue)$/i;

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Money uses the decimal Money value object, never float arithmetic' },
    schema: [],
    messages: {
      float:
        'Money must not use floating-point arithmetic. Use Money.add/sub/mul (or Prisma.Decimal), not "{{op}}".',
    },
  },
  create(context) {
    const file = (context.filename ?? context.getFilename()).replace(/\\/g, '/');
    if (/\/(money|decimal)\.(ts|tsx)$/i.test(file)) return {};

    /**
     * `Number(line.amount)` is the shape this rule kept missing: the operand is
     * a CallExpression, so neither side looked money-ish and `sum + Number(x)`
     * passed. Coercing to a float is precisely the thing forbidden, so the
     * coercion helpers are looked through rather than around.
     */
    const COERCIONS = new Set(['Number', 'parseFloat', 'parseInt']);

    const nameOf = (n) => {
      if (!n) return '';
      if (n.type === 'Identifier') return n.name;
      if (n.type === 'MemberExpression') return (n.property && n.property.name) || '';
      if (
        n.type === 'CallExpression' &&
        n.callee.type === 'Identifier' &&
        COERCIONS.has(n.callee.name) &&
        n.arguments.length > 0
      ) {
        return nameOf(n.arguments[0]);
      }
      // An accumulator carries whatever it was seeded with, and the seed for a
      // money reduce is a money expression, so the callback parameter is
      // treated as money when the other operand is.
      return '';
    };

    return {
      BinaryExpression(node) {
        if (!['+', '-', '*', '/'].includes(node.operator)) return;
        if (MONEYISH.test(nameOf(node.left)) || MONEYISH.test(nameOf(node.right))) {
          context.report({ node, messageId: 'float', data: { op: node.operator } });
        }
      },
    };
  },
};
