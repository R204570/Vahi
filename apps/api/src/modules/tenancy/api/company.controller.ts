import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { gstinSchema, stateCodeFromGstin, switchCompanySchema } from '@vahi/contracts';
import { z } from 'zod';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { ConflictError, NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';
import { SESSION_PORT, type SessionPort } from '../../identity/contracts/index.js';

const addGstinSchema = z.object({
  gstin: gstinSchema,
  /** Defaults to the company's legal name — they are the same thing far more often than not. */
  legalName: z.string().trim().min(2).max(200).optional(),
  registrationType: z.enum(['regular', 'composition', 'casual', 'sez', 'isd']).default('regular'),
  filingFrequency: z.enum(['monthly', 'qrmp']).default('monthly'),
  address: z.record(z.unknown()).optional(),
});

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
   * Registering a GSTIN.
   *
   * Everything derivable from the number is derived rather than asked for: the
   * state code decides CGST/SGST against IGST on every document, and a state
   * that disagrees with the GSTIN would mis-tax silently. The Zod schema has
   * already verified the check digit, so a transposed character never reaches
   * here — which matters, because it would surface weeks later as a mismatched
   * return rather than as an error anyone could act on.
   */
  @Post(':id/gst-registrations')
  @RequirePermission('company:update')
  async addGstin(
    @Param('id') id: string,
    @Body(zodBody(addGstinSchema)) input: z.infer<typeof addGstinSchema>,
  ) {
    const principal = this.principal();

    return this.db.withScope(
      { organizationId: principal.organizationId, companyId: id, userId: principal.userId },
      async (tx) => {
        const company = await tx.company.findFirst({
          where: { id },
          select: { id: true, legalName: true, tradeName: true },
        });
        if (!company) throw new NotFoundError('That company');

        const existing = await tx.gstRegistration.findFirst({
          where: { companyId: id, gstin: input.gstin },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictError('That GSTIN is already registered against this company.');
        }

        // The first registration is the primary one: a company with GSTINs and
        // no primary has no default place of supply, and every document would
        // have to ask.
        const count = await tx.gstRegistration.count({ where: { companyId: id } });

        const registration = await tx.gstRegistration.create({
          data: {
            companyId: id,
            gstin: input.gstin,
            stateCode: stateCodeFromGstin(input.gstin)!,
            legalName: input.legalName ?? company.legalName,
            tradeName: company.tradeName,
            registrationType: input.registrationType,
            filingFrequency: input.filingFrequency,
            address: (input.address ?? {}) as never,
            isPrimary: count === 0,
          },
          select: {
            id: true,
            gstin: true,
            stateCode: true,
            registrationType: true,
            filingFrequency: true,
            isPrimary: true,
          },
        });

        return registration;
      },
    );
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
