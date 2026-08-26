'use strict';

/**
 * TR-3.1.6 — the domain layer has zero imports from NestJS, Prisma, HTTP or any
 * I/O library. This is what keeps business rules testable in milliseconds and
 * portable if the framework changes.
 */
const FORBIDDEN = [
  /^@nestjs\b/,
  /^@prisma\b/,
  /^\.prisma\b/,
  /^prisma\b/,
  /^drizzle/,
  /^express$/,
  /^fastify$/,
  /^axios$/,
  /^node-fetch$/,
  /^ioredis$/,
  /^bullmq$/,
  /^node:(fs|net|http|https|dns|child_process|worker_threads)/,
  /^(fs|net|http|https|dns|child_process|worker_threads)$/,
  /\/infrastructure\//,
  /\/api\//,
];

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'TR-3.1.6 domain layer must be free of framework and I/O imports' },
    schema: [],
    messages: {
      impure:
        'TR-3.1.6 violation: domain/ must not import "{{spec}}". Business rules stay framework-free.',
    },
  },
  create(context) {
    const file = (context.filename ?? context.getFilename()).replace(/\\/g, '/');
    if (!/\/domain\//.test(file)) return {};
    return {
      ImportDeclaration(node) {
        const spec = node.source.value;
        if (typeof spec === 'string' && FORBIDDEN.some((re) => re.test(spec))) {
          context.report({ node, messageId: 'impure', data: { spec } });
        }
      },
    };
  },
};
