import { Controller, Get, NotFoundException, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { ReportRegistry } from '../../../kernel/registry/report.registry.js';

@Controller('api/v1/reports')
export class ReportController {
  constructor(
    private readonly db: TenantDb,
    private readonly reports: ReportRegistry,
  ) {}

  /**
   * The index is assembled from the registry and filtered by what the caller
   * actually holds, so a report they cannot open never appears as a tab they
   * then get refused from.
   */
  @Get()
  @RequirePermission('report:read')
  list() {
    const principal = this.principal();
    const groups = this.reports.visibleTo(principal.permissions);

    return {
      groups: Object.entries(groups).map(([group, reports]) => ({
        group,
        reports: reports.map((r) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          period: r.period,
          exporters: r.exporters,
        })),
      })),
    };
  }

  @Get(':id')
  @RequirePermission('report:read')
  async run(@Param('id') id: string, @Query() query: Record<string, string>) {
    const principal = this.principal();
    const report = this.reports.get(id);

    // A report the caller cannot open and one that does not exist give the same
    // answer: the difference would say what this deployment has enabled.
    if (!report || !principal.permissions.includes(report.permission)) {
      throw new NotFoundError('That report');
    }

    const result = await this.db.withCompany(principal, (tx) =>
      report.run(tx, { ...query, companyId: principal.companyId! }),
    );

    return {
      id: report.id,
      title: report.title,
      ...result,
    };
  }

  /**
   * SEC-7.6 — an export is itself an audited event. The audit interceptor
   * records it because the route declares `report:export`; what it cannot know
   * is the row count, so that goes into the response headers where the log
   * picks it up alongside.
   */
  @Get(':id/export.csv')
  @RequirePermission('report:export')
  async exportCsv(
    @Param('id') id: string,
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const principal = this.principal();
    const report = this.reports.get(id);
    if (!report || !report.exporters.includes('csv')) {
      throw new NotFoundException();
    }

    const result = await this.db.withCompany(principal, (tx) =>
      report.run(tx, { ...query, companyId: principal.companyId! }),
    );

    const header = result.columns.map((c) => csvCell(c.header)).join(',');
    const body = result.rows
      .map((row) => result.columns.map((c) => csvCell(String(row[c.key] ?? ''))).join(','))
      .join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${report.id}-${query.to ?? 'today'}.csv"`,
    );
    res.setHeader('X-Row-Count', String(result.rows.length));

    return `${header}\n${body}\n`;
  }

  private principal() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) throw new NotFoundError('No company is selected');
    return principal;
  }
}

/**
 * RFC 4180 quoting.
 *
 * The leading-character guard is not decoration: a cell beginning `=`, `+`, `-`
 * or `@` is executed as a formula when the file is opened in Excel, which turns
 * a party name someone else controls into code running on an accountant's
 * machine. Prefixing a tab neutralises it while leaving the value readable.
 */
function csvCell(value: string): string {
  const dangerous = /^[=+\-@\t\r]/.test(value);
  const escaped = (dangerous ? `\t${value}` : value).replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}
