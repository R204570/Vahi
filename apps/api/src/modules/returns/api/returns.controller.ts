import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { isoDateSchema, todayInIst } from '@vahi/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { toCsv } from '../../../kernel/http/csv.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';
import { ReturnsService } from '../application/returns.service.js';

const querySchema = z.object({
  month: z
    .string()
    .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Choose a month.')
    .default(() => todayInIst().slice(0, 7)),
  registration: z.string().uuid().optional(),
});
const closeSchema = z.object({ from: isoDateSchema, to: isoDateSchema });
const reopenSchema = z.object({
  reason: z.string().trim().min(3, 'Say why, so whoever reads the history knows.').max(300),
});

@Controller('api/v1/returns')
export class ReturnsController {
  constructor(
    private readonly db: TenantDb,
    private readonly returns: ReturnsService,
  ) {}

  @Get('gst')
  @RequirePermission('return:read')
  async gst(@Query() raw: Record<string, string>) {
    const { principal, companyId } = this.scope();
    const query = querySchema.parse(raw);
    return this.db.withCompany(principal, (tx) =>
      this.returns.prepare(tx, companyId, query.month, query.registration ?? null),
    );
  }

  @Get('gst/:form/:table.csv')
  @RequirePermission('return:read')
  async download(
    @Param('form') form: string,
    @Param('table') tableId: string,
    @Query() raw: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { principal, companyId } = this.scope();
    const query = querySchema.parse(raw);
    const data = await this.db.withCompany(principal, (tx) =>
      this.returns.prepare(tx, companyId, query.month, query.registration ?? null),
    );
    if (!data.registration) throw new NotFoundError('A GSTIN');
    const tables = form === 'gstr1' ? data.gstr1 : form === 'gstr3b' ? data.gstr3b.tables : [];
    const table = tables.find((t) => t.id === tableId);
    if (!table) throw new NotFoundError('That table');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${form}-${table.id}-${query.month}.csv"`);
    return toCsv(table.columns, table.rows);
  }

  @Post('closed-periods')
  @RequirePermission('return:file')
  async close(@Body(zodBody(closeSchema)) input: z.infer<typeof closeSchema>) {
    const { principal, companyId } = this.scope();
    return this.db.posting(principal, (tx) => this.returns.close(tx, companyId, input, principal.userId));
  }

  @Post('closed-periods/:id/reopen')
  @HttpCode(200)
  @RequirePermission('return:unlock')
  async reopen(@Param('id') id: string, @Body(zodBody(reopenSchema)) input: z.infer<typeof reopenSchema>) {
    const { principal, companyId } = this.scope();
    return this.db.posting(principal, (tx) =>
      this.returns.reopen(tx, companyId, z.string().uuid().parse(id), input.reason, principal.userId),
    );
  }

  private scope() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) throw new NotFoundError('No company is selected');
    return { principal, companyId: principal.companyId };
  }
}
