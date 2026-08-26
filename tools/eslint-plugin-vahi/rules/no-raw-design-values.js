'use strict';

/**
 * TR-3.4.4 — component files must not contain literal colours, radii, shadows,
 * font sizes or spacing. Everything resolves through tokens and recipes, which
 * is what makes the skin axis (TR-3.4) hold over time instead of decaying.
 *
 * The prototype violates this heavily; TR-3.4.5 makes fixing it an R1
 * deliverable, so this rule is on from the first commit of the port.
 */
const HEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const COLOR_FUNC = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\s*\(/;
const RAW_PROPS = new Set([
  'fontSize',
  'borderRadius',
  'boxShadow',
  'padding',
  'margin',
  'gap',
  'color',
  'background',
  'backgroundColor',
  'borderColor',
  'border',
  'lineHeight',
  'letterSpacing',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
]);
const EXEMPT = /\/ui\/(tokens|recipes|skins)\//;

const isTokenRef = (v) => typeof v === 'string' && /^\s*var\(--/.test(v);

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'TR-3.4.4 design values come from tokens, never literals' },
    schema: [],
    messages: {
      raw: 'TR-3.4.4 violation: raw design value {{value}}. Use a semantic token or a recipe in ui/.',
      inlineStyle:
        'TR-3.4.4 violation: inline style "{{prop}}" with a literal value. Move it into a recipe or a page skin.',
    },
  },
  create(context) {
    const file = (context.filename ?? context.getFilename()).replace(/\\/g, '/');
    if (EXEMPT.test(file)) return {};

    return {
      Literal(node) {
        const v = node.value;
        if (typeof v !== 'string' || isTokenRef(v)) return;
        if (HEX.test(v) || COLOR_FUNC.test(v)) {
          context.report({ node, messageId: 'raw', data: { value: JSON.stringify(v) } });
        }
      },
      JSXAttribute(node) {
        if (node.name && node.name.name !== 'style') return;
        const expr = node.value && node.value.expression;
        if (!expr || expr.type !== 'ObjectExpression') return;
        for (const prop of expr.properties) {
          if (prop.type !== 'Property') continue;
          const key = prop.key.name ?? prop.key.value;
          if (!RAW_PROPS.has(key)) continue;
          const val = prop.value;
          if (val.type === 'Literal' && !isTokenRef(val.value)) {
            context.report({ node: prop, messageId: 'inlineStyle', data: { prop: key } });
          }
        }
      },
    };
  },
};
