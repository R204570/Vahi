import { PrismaClient } from '../generated/prisma/index.js';

/**
 * Reference data and the system roles.
 *
 * Idempotent by construction — every write is an upsert, so this can run on
 * every deploy without a guard and without duplicating anything.
 *
 * The permission *catalogue* is assembled at boot from the enabled modules
 * (TR-3.2.1). What is seeded here is which permissions each system role holds,
 * expressed by name so the seed does not need to know the catalogue.
 */

const prisma = new PrismaClient();

/** database.md §17 — the portal-accepted unit codes. */
const UQC_CODES: ReadonlyArray<[string, string]> = [
  ['NOS', 'Numbers'], ['PCS', 'Pieces'], ['KGS', 'Kilograms'], ['GMS', 'Grams'],
  ['TON', 'Tonnes'], ['LTR', 'Litres'], ['MLT', 'Millilitres'], ['MTR', 'Metres'],
  ['CMS', 'Centimetres'], ['KME', 'Kilometres'], ['SQM', 'Square metres'],
  ['SQF', 'Square feet'], ['CBM', 'Cubic metres'], ['BAG', 'Bags'], ['BOX', 'Boxes'],
  ['BTL', 'Bottles'], ['BDL', 'Bundles'], ['CAN', 'Cans'], ['CTN', 'Cartons'],
  ['DOZ', 'Dozens'], ['DRM', 'Drums'], ['PAC', 'Packs'], ['PRS', 'Pairs'],
  ['ROL', 'Rolls'], ['SET', 'Sets'], ['TBS', 'Tablets'], ['UNT', 'Units'],
  ['OTH', 'Others'],
];

/**
 * A starter HSN set with current rates. Real deployments import the full
 * schedule; this is enough to raise an invoice on day one.
 *
 * Rates are effective-dated rows (TR-3.2.3), so a rate change is a data change.
 */
const HSN: ReadonlyArray<{ code: string; description: string; rate: number; service?: boolean }> = [
  { code: '1001', description: 'Wheat and meslin', rate: 0 },
  { code: '5208', description: 'Woven cotton fabrics', rate: 5 },
  { code: '5407', description: 'Woven fabrics of synthetic filament yarn', rate: 5 },
  { code: '6109', description: 'T-shirts, singlets and vests, knitted', rate: 5 },
  { code: '3004', description: 'Medicaments, packaged for retail sale', rate: 12 },
  { code: '4820', description: 'Registers, account books, notebooks', rate: 18 },
  { code: '8471', description: 'Automatic data processing machines', rate: 18 },
  { code: '8517', description: 'Telephone sets and smartphones', rate: 18 },
  { code: '9403', description: 'Other furniture and parts thereof', rate: 18 },
  { code: '2402', description: 'Cigars, cheroots and cigarettes', rate: 28 },
  { code: '8703', description: 'Motor cars and other motor vehicles', rate: 28 },
  { code: '998311', description: 'Management consulting services', rate: 18, service: true },
  { code: '998313', description: 'Information technology consulting', rate: 18, service: true },
  { code: '998212', description: 'Legal services', rate: 18, service: true },
  { code: '996511', description: 'Road transport of goods', rate: 5, service: true },
  { code: '997212', description: 'Rental of non-residential property', rate: 18, service: true },
];

/**
 * The five system roles from database.md §4.1, as permission *patterns*.
 * `*` matches any subject; `subject:*` matches any action on that subject.
 * Owner is deliberately absent — it is resolved as "everything the enabled
 * modules registered", so it gains new permissions automatically.
 */
const SYSTEM_ROLES: ReadonlyArray<{
  key: string;
  name: string;
  description: string;
  isReadOnly?: boolean;
  countsTowardsSeatLimit?: boolean;
  patterns: readonly string[];
}> = [
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Full day-to-day bookkeeping, without user or billing control.',
    patterns: [
      'company:read', 'party:*', 'item:*', 'account:*',
      'invoice:*', 'purchase:*', 'payment:*', 'banking:*',
      'inventory:*', 'asset:*', 'report:*', 'return:read', 'return:file',
    ],
  },
  {
    key: 'billing_operator',
    name: 'Billing operator',
    description: 'Raises invoices and receipts. Cannot see reports or change masters.',
    patterns: [
      'company:read', 'party:read', 'party:create', 'item:read',
      'invoice:read', 'invoice:create', 'invoice:post', 'invoice:export',
      'payment:read', 'payment:create',
    ],
  },
  {
    key: 'auditor',
    name: 'Auditor',
    description: 'Read-only across the books. Does not count towards the seat limit.',
    isReadOnly: true,
    countsTowardsSeatLimit: false,
    patterns: ['*:read', '*:export'],
  },
  {
    key: 'practice_partner',
    name: 'Practice partner',
    description: 'A CA acting on client books under a granted authorisation.',
    patterns: [
      'company:read', 'party:read', 'item:read', 'account:*',
      'invoice:read', 'purchase:read', 'payment:read', 'banking:read', 'asset:read',
      'report:*', 'return:*',
    ],
  },
];

async function main(): Promise<void> {
  console.log('Seeding reference data…');

  for (const [code, description] of UQC_CODES) {
    await prisma.uqcCode.upsert({
      where: { code },
      create: { code, description },
      update: { description },
    });
  }
  console.log(`  ${UQC_CODES.length} unit codes`);

  for (const entry of HSN) {
    await prisma.hsnCode.upsert({
      where: { code: entry.code },
      create: {
        code: entry.code,
        description: entry.description,
        isService: entry.service ?? false,
        minDigits: entry.service ? 6 : 4,
      },
      update: { description: entry.description },
    });

    // The exclusion constraint forbids overlapping periods, so an existing open
    // row must be found rather than blindly inserted alongside.
    const existing = await prisma.hsnTaxRate.findFirst({
      where: { hsnCode: entry.code, effectiveTo: null },
      select: { id: true },
    });
    if (!existing) {
      await prisma.hsnTaxRate.create({
        data: {
          hsnCode: entry.code,
          gstRate: entry.rate,
          effectiveFrom: new Date('2017-07-01'),
          notificationRef: 'Seed — verify against the current schedule before filing',
        },
      });
    }
  }
  console.log(`  ${HSN.length} HSN/SAC codes with rates`);

  for (const role of SYSTEM_ROLES) {
    /**
     * A NULL `organization_id` marks a system role shared by every
     * organization. The database enforces uniqueness of (NULL, key) with
     * `NULLS NOT DISTINCT`, but Prisma will not accept a null inside a compound
     * unique `where`, so this is find-then-write rather than an upsert. Still
     * idempotent, which is what matters for a seed that runs on every deploy.
     */
    const existingRole = await prisma.role.findFirst({
      where: { organizationId: null, key: role.key },
      select: { id: true },
    });

    const created = existingRole
      ? await prisma.role.update({
          where: { id: existingRole.id },
          data: { name: role.name, description: role.description },
          select: { id: true },
        })
      : await prisma.role.create({
          data: {
            organizationId: null,
            key: role.key,
            name: role.name,
            description: role.description,
            isReadOnly: role.isReadOnly ?? false,
            countsTowardsSeatLimit: role.countsTowardsSeatLimit ?? true,
            isSystem: true,
          },
          select: { id: true },
        });

    await prisma.rolePermission.deleteMany({ where: { roleId: created.id } });
    await prisma.rolePermission.createMany({
      data: role.patterns.map((permission) => ({ roleId: created.id, permission })),
      skipDuplicates: true,
    });
  }
  console.log(`  ${SYSTEM_ROLES.length} system roles`);

  console.log('Done.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
