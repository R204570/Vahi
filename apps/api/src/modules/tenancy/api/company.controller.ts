import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { switchCompanySchema } from '@vahi/contracts';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';
import { SESSION_PORT, type SessionPort } from '../../identity/contracts/index.js';

@Controller('api/v1/companies')
export class CompanyController {
  constructor(
    private readonly db: TenantDb,
    @Inject(SESSION_PORT) private readonly sessions: SessionPort,
  ) {}

  @Get()
  @RequirePermission('company:read')
  async list() {
    const principal = this.principal();
    return this.db.withScope(
      { organizationId: principal.organizationId, companyId: null, userId: principal.userId },
      async (tx) =>
        tx.company.findMany({
          where: { archivedAt: null },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            legalName: true,
            tradeName: true,
            entityType: true,
            booksBeginOn: true,
            gstRegistrations: { select: { gstin: true, stateCode: true, isPrimary: true } },
          },
        }),
    );
  }

  @Get(':id')
  @RequirePermission('company:read')
  async detail(@Param('id') id: string) {
    const principal = this.principal();

    const company = await this.db.withScope(
      { organizationId: principal.organizationId, companyId: id, userId: principal.userId },
      async (tx) =>
        tx.company.findFirst({
          where: { id },
          select: {
            id: true,
            legalName: true,
            tradeName: true,
            entityType: true,
            industry: true,
            booksBeginOn: true,
            baseCurrency: true,
            timezone: true,
            valuationMethod: true,
            roundingPolicy: true,
            branding: true,
            settings: true,
            gstRegistrations: true,
            financialYears: { orderBy: { startsOn: 'asc' } },
          },
        }),
    );

    // Row-level security has already reduced this to nothing if the company
    // belongs to another tenant, so "not found" is the honest answer either way.
    if (!company) throw new NotFoundError('That company');
    return company;
  }

  /**
   * Switching company re-scopes the session. The new company id is written to
   * the session row rather than trusted from the request on subsequent calls —
   * SEC-4.2 requires the tenant scope to come from the verified token, and this
   * is the one place it is allowed to change.
   */
  @Post('switch')
  @RequirePermission('company:read')
  @HttpCode(200)
  async switch(@Body(zodBody(switchCompanySchema)) input: { companyId: string }) {
    const principal = this.principal();

    const permitted = await this.db.withScope(
      { organizationId: principal.organizationId, companyId: null, userId: principal.userId },
      async (tx) =>
        tx.company.findFirst({ where: { id: input.companyId }, select: { id: true } }),
    );
    if (!permitted) throw new NotFoundError('That company');

    await this.sessions.setActiveCompany(principal.sessionId, input.companyId);
    return { activeCompanyId: input.companyId };
  }

  private principal() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    return principal;
  }
}
