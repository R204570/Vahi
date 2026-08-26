import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { hsnSchema } from '@vahi/contracts';
import { z } from 'zod';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { ConflictError, NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { Public, RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';

const createItemSchema = z.object({
  name: z.string().trim().min(2).max(200),
  sku: z.string().trim().max(60).optional(),
  description: z.string().trim().max(1000).nullish(),
  itemType: z.enum(['goods', 'service']).default('goods'),
  hsnCode: hsnSchema.nullish(),
  uqc: z.string().length(3).nullish(),
  uomLabel: z.string().trim().max(20).nullish(),
  gstRate: z.string().regex(/^\d+(\.\d{1,4})?$/).nullish(),
  saleRate: z.string().regex(/^\d+(\.\d{1,4})?$/).nullish(),
  purchaseRate: z.string().regex(/^\d+(\.\d{1,4})?$/).nullish(),
});

@Controller('api/v1/items')
export class ItemController {
  constructor(private readonly db: TenantDb) {}

  @Get()
  @RequirePermission('item:read')
  async list(@Query() query: Record<string, string>) {
    const principal = this.principal();
    const search = query.q?.trim();

    return this.db.withCompany(principal, async (tx) => {
      const rows = await tx.item.findMany({
        where: {
          archivedAt: null,
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: 'insensitive' } },
                  { sku: { contains: search, mode: 'insensitive' } },
                  { hsnCode: { startsWith: search } },
                ],
              }
            : {}),
        },
        orderBy: { name: 'asc' },
        take: Math.min(Number(query.limit ?? 50), 200),
        select: {
          id: true,
          sku: true,
          name: true,
          itemType: true,
          hsnCode: true,
          uqc: true,
          uomLabel: true,
          gstRate: true,
          saleRate: true,
          purchaseRate: true,
        },
      });

      return {
        items: rows.map((i) => ({
          ...i,
          // Decimals leave as strings. TR-6.7 — an unformatted decimal string,
          // never a float, all the way to the browser.
          gstRate: i.gstRate?.toString() ?? null,
          saleRate: i.saleRate?.toString() ?? null,
          purchaseRate: i.purchaseRate?.toString() ?? null,
        })),
        nextCursor: null,
        prevCursor: null,
      };
    });
  }

  @Post()
  @RequirePermission('item:create')
  async create(@Body(zodBody(createItemSchema)) input: z.infer<typeof createItemSchema>) {
    const principal = this.principal();

    return this.db.withCompany(principal, async (tx) => {
      const existing = await tx.item.findFirst({
        where: { name: input.name, archivedAt: null },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictError(
          `An item named "${input.name}" is already on file. Open it instead of creating a second one.`,
        );
      }

      // Same row-lock allocator the party master uses: COUNT(*) collides under
      // concurrency and reuses codes after archival.
      const [allocated] = await tx.$queryRaw<Array<{ allocate_code: string }>>`
        SELECT masters.allocate_code(${principal.companyId}::uuid, 'item', 'SKU-', 4)`;

      const item = await tx.item.create({
        data: {
          companyId: principal.companyId!,
          sku: input.sku || (allocated?.allocate_code ?? 'SKU-0001'),
          name: input.name,
          description: input.description ?? null,
          itemType: input.itemType,
          hsnCode: input.hsnCode ?? null,
          uqc: input.uqc ?? null,
          uomLabel: input.uomLabel ?? null,
          gstRate: input.gstRate ?? null,
          saleRate: input.saleRate ?? null,
          purchaseRate: input.purchaseRate ?? null,
        },
        select: { id: true, sku: true, name: true, gstRate: true, saleRate: true },
      });

      return {
        ...item,
        gstRate: item.gstRate?.toString() ?? null,
        saleRate: item.saleRate?.toString() ?? null,
      };
    });
  }

  private principal() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) throw new NotFoundError('No company is selected');
    return principal;
  }
}

/**
 * HSN and SAC lookup.
 *
 * Reference data, shared by every tenant, and the reason it is `@Public()`:
 * the HSN schedule is published by the government. Gating it behind a session
 * would protect nothing and would stop the sign-up flow from suggesting a rate
 * before a company exists.
 *
 * The rate returned is the one in force on the date asked for — effective-dated
 * rows (TR-3.2.3), so "what rate applied last October" has an answer that does
 * not change when the current rate does.
 */
@Controller('api/v1/hsn')
export class HsnController {
  constructor(private readonly db: TenantDb) {}

  @Public()
  @Get()
  async search(@Query() query: Record<string, string>) {
    const search = query.q?.trim();
    const asOf = query.asOf ? new Date(query.asOf) : new Date();

    // Reference data is not tenant-scoped, so this runs unscoped by design —
    // hsn_codes and hsn_tax_rates carry no company_id and no RLS policy.
    return this.db.unscoped(async (prisma) => {
      const codes = await prisma.hsnCode.findMany({
        where: search
          ? {
              OR: [
                { code: { startsWith: search } },
                { description: { contains: search, mode: 'insensitive' } },
              ],
            }
          : undefined,
        orderBy: { code: 'asc' },
        take: Math.min(Number(query.limit ?? 20), 100),
        select: {
          code: true,
          description: true,
          isService: true,
          rates: {
            where: {
              effectiveFrom: { lte: asOf },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
            },
            orderBy: { effectiveFrom: 'desc' },
            take: 1,
            select: { gstRate: true, cessRate: true, notificationRef: true },
          },
        },
      });

      return {
        items: codes.map((c) => ({
          code: c.code,
          description: c.description,
          isService: c.isService,
          gstRate: c.rates[0]?.gstRate.toString() ?? null,
          cessRate: c.rates[0]?.cessRate.toString() ?? null,
          // Shown beside the rate so a user can check it against the circular.
          notificationRef: c.rates[0]?.notificationRef ?? null,
        })),
      };
    });
  }
}

/**
 * The chart of accounts.
 *
 * Read-only for now: accounts are seeded on provisioning and created as a
 * side-effect of adding a party. A screen for editing them belongs with
 * Settings, which does not exist yet — and offering a half-built editor for the
 * structure every posting depends on would be worse than offering none.
 */
@Controller('api/v1/accounts')
export class AccountController {
  constructor(private readonly db: TenantDb) {}

  @Get()
  @RequirePermission('account:read')
  async list(@Query() query: Record<string, string>) {
    const principal = this.principal();

    // `?kind=cash,bank` — the receipt screen wants somewhere money can land,
    // not the whole chart.
    const kinds = query.kind?.split(',').map((k) => k.trim()).filter(Boolean);

    return this.db.withCompany(principal, async (tx) => {
      const rows = await tx.ledgerAccount.findMany({
        where: {
          archivedAt: null,
          ...(kinds?.length ? { accountKind: { in: kinds } } : {}),
        },
        orderBy: { code: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          accountKind: true,
          isSystem: true,
          group: { select: { name: true, nature: true, schedule3Head: true } },
        },
      });

      return { items: rows };
    });
  }

  private principal() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) throw new NotFoundError('No company is selected');
    return principal;
  }
}
