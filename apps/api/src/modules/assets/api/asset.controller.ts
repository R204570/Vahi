import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { financialYearOf, isoDateSchema, Money, todayInIst } from '@vahi/contracts';
import { z } from 'zod';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';
import { AssetService } from '../application/asset.service.js';
import { DepreciationService } from '../application/depreciation.service.js';
import { loadAsset, loadRegister } from '../application/register.js';
import { assetDetail, assetSummary, taxYear } from '../application/views.js';
import { ASSET_CATEGORIES, RESIDUAL_PERCENT } from '../domain/catalogue.js';

/** Paise, not the ledger's four places: nobody buys a laptop for ₹1.0001. */
const amount = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, 'Enter an amount like 45000 or 45000.50.');
const id = z.string().uuid();

const createSchema = z.object({
  name: z.string().trim().min(1, 'Give it a name you will recognise.').max(200),
  identifier: z.string().trim().max(120).nullish(),
  category: z.string().max(60),
  acquiredOn: isoDateSchema,
  putToUseOn: isoDateSchema.nullish(),
  cost: amount,
  residualValue: amount.nullish(),
  lifeYears: z.number().int('Use whole years.').min(1).max(99).nullish(),
  method: z.enum(['slm', 'wdv']).default('slm'),
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('bill'), lineId: id }),
    z.object({ kind: z.literal('direct'), accountId: id }),
    z.object({ kind: z.literal('opening'), accumulated: amount.default('0'), taxValue: amount.nullish() }),
  ]),
});

const disposeSchema = z.object({
  on: isoDateSchema,
  value: amount,
  reference: z.string().trim().max(120).nullish(),
  proceeds: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('account'), accountId: id }),
      z.object({ kind: z.literal('invoice'), voucherId: id }),
    ])
    .nullish(),
});

const dateSchema = z.object({ on: isoDateSchema });
const runSchema = z.object({ to: isoDateSchema });
const acceptSchema = z.object({ accept: z.boolean() });

@Controller('api/v1/assets')
export class AssetController {
  constructor(
    private readonly db: TenantDb,
    private readonly assets: AssetService,
    private readonly depreciation: DepreciationService,
  ) {}

  @Get()
  @RequirePermission('asset:read')
  async list() {
    const { companyId, principal } = this.scope();
    return this.db.withCompany(principal, async (tx) => {
      const register = await loadRegister(tx, companyId);
      const items = register.map(assetSummary);
      const held = items.filter((item) => !item.disposal);
      const sum = (key: 'cost' | 'writtenOff' | 'bookValue') =>
        Money.sum(held.map((item) => Money.of(item[key]))).toString();
      const last = await this.depreciation.lastRun(tx, companyId);
      return {
        items,
        totals: { cost: sum('cost'), writtenOff: sum('writtenOff'), bookValue: sum('bookValue') },
        chargedTo: last?.to ?? null,
        waiting: (await this.assets.billLines(tx, companyId)).length,
      };
    });
  }

  @Get('options')
  @RequirePermission('asset:read')
  async options() {
    const { companyId, principal } = this.scope();
    return this.db.withCompany(principal, async (tx) => {
      const company = await tx.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { booksBeginOn: true },
      });
      return {
        categories: ASSET_CATEGORIES.map((c) => ({
          key: c.key,
          name: c.name,
          examples: c.examples,
          accountCode: c.accountCode,
          taxRate: c.tax?.rate ?? null,
          lifeYears: c.lifeYears,
          depreciates: c.tax !== null,
          residualPercent: c.tax && !c.intangible ? RESIDUAL_PERCENT : 0,
        })),
        billLines: await this.assets.billLines(tx, companyId),
        booksBeginOn: company.booksBeginOn.toISOString().slice(0, 10),
      };
    });
  }

  /** F13 AC1: the tax figure beside the books figure, for one financial year. */
  @Get('tax')
  @RequirePermission('asset:read')
  async tax(@Query('year') year?: string) {
    const { companyId, principal } = this.scope();
    const startYear = z.coerce
      .number()
      .int()
      .min(2000)
      .max(2100)
      .parse(year ?? financialYearOf(todayInIst()).startYear);
    return this.db.withCompany(principal, async (tx) =>
      taxYear(await loadRegister(tx, companyId), startYear),
    );
  }

  @Get('depreciation')
  @RequirePermission('asset:read')
  async runs() {
    const { companyId, principal } = this.scope();
    return this.db.withCompany(principal, async (tx) => {
      const runs = await tx.depreciationRun.findMany({
        where: { companyId },
        orderBy: { runAt: 'desc' },
        select: {
          id: true,
          periodStart: true,
          periodEnd: true,
          total: true,
          status: true,
          voucher: { select: { number: true } },
          reversalVoucher: { select: { number: true } },
          _count: { select: { lines: true } },
        },
      });
      const last = await this.depreciation.lastRun(tx, companyId);
      return {
        items: runs.map((run) => ({
          id: run.id,
          from: run.periodStart.toISOString().slice(0, 10),
          to: run.periodEnd.toISOString().slice(0, 10),
          total: run.total.toString(),
          status: run.status,
          number: run.voucher.number,
          undoneBy: run.reversalVoucher?.number ?? null,
          assets: run._count.lines,
          canUndo: run.id === last?.id,
        })),
      };
    });
  }

  @Get('depreciation/preview')
  @RequirePermission('asset:read')
  async preview(@Query('to') to?: string) {
    const { companyId, principal } = this.scope();
    const date = isoDateSchema.parse(to);
    return this.db.withCompany(principal, async (tx) => {
      const plan = await this.depreciation.plan(tx, companyId, date);
      return {
        from: plan.from,
        to: plan.to,
        year: plan.year.label,
        total: plan.total.toString(),
        lines: plan.lines.map((line) => ({
          id: line.asset.id,
          code: line.asset.code,
          name: line.asset.name,
          opening: line.opening.toString(),
          depreciation: line.depreciation.toString(),
          closing: line.closing.toString(),
        })),
      };
    });
  }

  @Post('depreciation')
  @RequirePermission('asset:post')
  async run(@Body(zodBody(runSchema)) input: z.infer<typeof runSchema>) {
    const { companyId, principal } = this.scope();
    return this.db.posting(principal, (tx) =>
      this.depreciation.run(tx, companyId, input.to, principal.userId),
    );
  }

  @Post('depreciation/:id/undo')
  @HttpCode(200)
  @RequirePermission('asset:post')
  async undoRun(@Param('id') runId: string) {
    const { companyId, principal } = this.scope();
    return this.db.posting(principal, (tx) =>
      this.depreciation.undo(tx, companyId, id.parse(runId), principal.userId),
    );
  }

  @Post()
  @RequirePermission('asset:create')
  async create(@Body(zodBody(createSchema)) input: z.infer<typeof createSchema>) {
    const { companyId, principal } = this.scope();
    const { source } = input;
    return this.db.posting(principal, (tx) =>
      this.assets.create(
        tx,
        companyId,
        {
          ...input,
          identifier: input.identifier || null,
          putToUseOn: input.putToUseOn ?? null,
          residualValue: input.residualValue ?? null,
          lifeYears: input.lifeYears ?? null,
          source: source.kind === 'opening' ? { ...source, taxValue: source.taxValue ?? null } : source,
        },
        principal.userId,
      ),
    );
  }

  @Get(':id')
  @RequirePermission('asset:read')
  async detail(@Param('id') assetId: string) {
    const { companyId, principal } = this.scope();
    return this.db.withCompany(principal, async (tx) =>
      assetDetail(await loadAsset(tx, companyId, id.parse(assetId))),
    );
  }

  @Post(':id/put-to-use')
  @HttpCode(200)
  @RequirePermission('asset:create')
  async putToUse(@Param('id') assetId: string, @Body(zodBody(dateSchema)) input: z.infer<typeof dateSchema>) {
    const { companyId, principal } = this.scope();
    return this.db.posting(principal, (tx) =>
      this.assets.putToUse(tx, companyId, id.parse(assetId), input.on),
    );
  }

  @Post(':id/dispose')
  @HttpCode(200)
  @RequirePermission('asset:post')
  async dispose(@Param('id') assetId: string, @Body(zodBody(disposeSchema)) input: z.infer<typeof disposeSchema>) {
    const { companyId, principal } = this.scope();
    return this.db.posting(principal, (tx) =>
      this.assets.dispose(
        tx,
        companyId,
        id.parse(assetId),
        { ...input, reference: input.reference || null, proceeds: input.proceeds ?? null },
        principal.userId,
      ),
    );
  }

  @Post(':id/undo-disposal')
  @HttpCode(200)
  @RequirePermission('asset:post')
  async undoDisposal(@Param('id') assetId: string) {
    const { companyId, principal } = this.scope();
    return this.db.posting(principal, (tx) =>
      this.assets.undoDisposal(tx, companyId, id.parse(assetId), principal.userId),
    );
  }

  @Post(':id/remove')
  @HttpCode(200)
  @RequirePermission('asset:post')
  async remove(@Param('id') assetId: string) {
    const { companyId, principal } = this.scope();
    return this.db.posting(principal, (tx) =>
      this.assets.remove(tx, companyId, id.parse(assetId), principal.userId),
    );
  }

  @Post(':id/additional-depreciation')
  @HttpCode(200)
  @RequirePermission('asset:approve')
  async additional(@Param('id') assetId: string, @Body(zodBody(acceptSchema)) input: z.infer<typeof acceptSchema>) {
    const { companyId, principal } = this.scope();
    return this.db.withCompany(principal, (tx) =>
      this.assets.setAdditional(tx, companyId, id.parse(assetId), input.accept, principal.userId),
    );
  }

  private scope() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) throw new NotFoundError('No company is selected');
    return { principal, companyId: principal.companyId };
  }
}
