'use strict';
const path = require('node:path');

/**
 * TR-3.1.2 — a module may only be reached through its `contracts/` folder.
 * Importing another module's domain/, application/, infrastructure/ or api/
 * fails the build.
 */
const INTERNAL = new Set(['domain', 'application', 'infrastructure', 'api']);

function moduleOf(file) {
  const m = file.replace(/\\/g, '/').match(/\/src\/modules\/([^/]+)\//);
  return m ? m[1] : null;
}

function resolveTarget(fromFile, spec) {
  const aliased = spec.match(/(?:^|\/)modules\/([^/]+)\/([^/]+)/);
  if (aliased) return { module: aliased[1], layer: aliased[2] };
  if (!spec.startsWith('.')) return null;
  const abs = path.resolve(path.dirname(fromFile), spec).replace(/\\/g, '/');
  const rel = abs.match(/\/src\/modules\/([^/]+)\/([^/]+)/);
  return rel ? { module: rel[1], layer: rel[2] } : null;
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'TR-3.1.2 cross-module imports must go through contracts/' },
    schema: [],
    messages: {
      crossed:
        'TR-3.1.2 violation: module "{{from}}" reaches into "{{to}}/{{layer}}". Only "{{to}}/contracts" is importable across modules.',
    },
  },
  create(context) {
    const file = context.filename ?? context.getFilename();
    const self = moduleOf(file);
    if (!self) return {};

    const check = (node, spec) => {
      if (typeof spec !== 'string') return;
      const target = resolveTarget(file, spec);
      if (!target || target.module === self) return;
      if (!INTERNAL.has(target.layer)) return;
      context.report({
        node,
        messageId: 'crossed',
        data: { from: self, to: target.module, layer: target.layer },
      });
    };

    return {
      ImportDeclaration: (n) => check(n, n.source.value),
      ExportNamedDeclaration: (n) => n.source && check(n, n.source.value),
      ExportAllDeclaration: (n) => n.source && check(n, n.source.value),
    };
  },
};
