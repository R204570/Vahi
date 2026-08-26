'use strict';

/**
 * MOD-5 — dependency-cruiser reports zero cross-module boundary violations.
 *
 * This encodes the dependency rules from Architecture.md §5. Any edge not in
 * that diagram is a build failure until an ADR adds it here.
 */

const PLATFORM = [
  'identity',
  'tenancy',
  'authorization',
  'audit',
  'documents',
  'notifications',
  'subscription',
];
const READ_SIDE = ['reporting', 'insights', 'practice'];
const WRITE_SIDE = [
  'billing',
  'purchases',
  'payments',
  'inventory',
  'banking',
  'assets',
  'ledger',
  'gst-compliance',
  'e-invoicing',
  'migration',
];

const group = (names) => `^apps/api/src/modules/(${names.join('|')})/`;

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'A cycle between modules means they are really one module. Merge or invert.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'module-contracts-only',
      severity: 'error',
      comment:
        'TR-3.1.2 — a module is reachable only through contracts/. Reaching into domain/, ' +
        'application/, infrastructure/ or api/ of another module fails the build.',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: {
        path: '^apps/api/src/modules/([^/]+)/(domain|application|infrastructure|api)/',
        pathNot: [
          '^apps/api/src/modules/$1/',
          '\\.(spec|test)\\.ts$',
        ],
      },
    },
    {
      name: 'platform-independent-of-domain',
      severity: 'error',
      comment:
        'Architecture §5 rule 1 — platform modules must not depend on domain modules. ' +
        'Identity does not know what an invoice is.',
      from: { path: group(PLATFORM) },
      to: { path: group([...WRITE_SIDE, ...READ_SIDE]) },
    },
    {
      name: 'ledger-depends-only-on-platform',
      severity: 'error',
      comment:
        'Architecture §5 rule 2 — everything accounting-related depends on ledger, never the reverse. ' +
        'The one exception is tax-engine, which is pure and is recorded in ADR-0001.',
      from: { path: '^apps/api/src/modules/ledger/' },
      to: {
        path: '^apps/api/src/modules/',
        pathNot: [group([...PLATFORM, 'ledger', 'numbering']), '^apps/api/src/modules/tax-engine/contracts/'],
      },
    },
    {
      name: 'app-layer-uses-contracts-only',
      severity: 'error',
      comment:
        'src/app is the composition root: it may orchestrate several modules, but only ' +
        'through their published contracts, never by reaching into their internals.',
      from: { path: '^apps/api/src/app/' },
      to: { path: '^apps/api/src/modules/[^/]+/(domain|application|infrastructure|api)/' },
    },
    {
      name: 'tax-engine-is-pure',
      severity: 'error',
      comment:
        'Architecture §5 rule 3 — tax-engine depends on nothing. It is called, it never calls.',
      from: { path: '^apps/api/src/modules/tax-engine/' },
      to: { path: '^apps/api/src/modules/(?!tax-engine/)' },
    },
    {
      name: 'read-side-not-depended-upon',
      severity: 'error',
      comment:
        'Architecture §5 rule 4 — write-side modules must not depend on reporting/insights/practice.',
      from: { path: group(WRITE_SIDE) },
      to: { path: group(READ_SIDE) },
    },
    {
      name: 'domain-layer-is-pure',
      severity: 'error',
      comment: 'TR-3.1.6 — domain/ imports no framework and no I/O.',
      from: { path: '/domain/' },
      to: {
        path: 'node_modules/(@nestjs|@prisma|\\.prisma|express|fastify|axios|ioredis|bullmq)',
      },
    },
    {
      name: 'kernel-knows-no-modules',
      severity: 'error',
      comment:
        'The kernel provides ports and infrastructure. If it imports a module, the dependency is upside down.',
      from: { path: '^apps/api/src/kernel/' },
      to: { path: '^apps/api/src/modules/' },
    },
    {
      name: 'no-orphans',
      severity: 'warn',
      from: { orphan: true, pathNot: ['\\.d\\.ts$', '(^|/)index\\.ts$', '\\.config\\.'] },
      to: {},
    },
    {
      name: 'not-to-dev-dep',
      severity: 'error',
      comment: 'Production code must not import a devDependency.',
      from: { path: '^apps/api/src', pathNot: '\\.(spec|test)\\.ts$' },
      to: { dependencyTypes: ['npm-dev'] },
    },
  ],

  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(dist|build|generated|coverage)/' },
    tsPreCompilationDeps: true,
    // No `tsConfig` here on purpose: dependency-cruiser resolves an `extends`
    // path relative to the working directory rather than to the config file,
    // which breaks in a workspace. Nothing is lost — `@vahi/contracts` resolves
    // through the workspace symlink, so there are no path aliases to teach it.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.js', '.ts', '.json'],
    },
    reporterOptions: {
      dot: { collapsePattern: 'node_modules/(@[^/]+/[^/]+|[^/]+)' },
      archi: { collapsePattern: '^apps/api/src/modules/[^/]+' },
    },
  },
};
