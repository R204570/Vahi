import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common';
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

const updateGstinSchema = addGstinSchema.pick({ filingFrequency: true }).required();

const updateCompanySchema = z.object({
  legalName: z.string().trim().min(2).max(200).optional(),
  tradeName: z.string().trim().max(200).nullish(),
  industry: z.string().trim().max(120).nullish(),
  timezone: z.string().trim().max(60).optional(),
  /**
   * Changing these two re-interprets figures already posted, which is why they
   * are settings rather than fields: the valuation method decides what stock is
   * worth, and the rounding policy decides what an invoice totals.
   */
  valuationMethod: z.enum(['fifo', 'weighted_average']).optional(),
  roundingPolicy: z.enum(['nearest_1', 'nearest_5p', 'none']).optional(),
  branding: z.record(z.unknown()).optional(),
});

/**
 * Strict, unlike the rest of the schemas here, and deliberately so. The one
 * field a caller will reach for and must never get is `nextNumber`. Zod's
 * default is to strip what it does not recognise, which would answer 200 to
 * `{"nextNumber": 500}` and leave the caller believing the counter moved. For
 * the field that Rule 46 hangs on, silence is the wrong answer — refuse it.
 */
const updateSeriesSchema = z
  .object({
    prefix: z.string().trim().max(20).optional(),
    suffix: z.string().trim().max(20).optional(),
    padding: z.number().int().min(1).max(10).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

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

  /** How often returns are filed. The GSTIN itself never changes: a new one is a new row. */
  @Patch(':id/gst-registrations/:registrationId')
  @RequirePermission('company:update')
  async updateGstin(
    @Param('id') id: string,
    @Param('registrationId') registrationId: string,
    @Body(zodBody(updateGstinSchema)) input: z.infer<typeof updateGstinSchema>,
  ) {
    const principal = this.principal();
    return this.db.withScope(
      { organizationId: principal.organizationId, companyId: id, userId: principal.userId },
      async (tx) => {
        const found = await tx.gstRegistration.findFirst({
          where: { id: registrationId, companyId: id },
          select: { id: true },
        });
        if (!found) throw new NotFoundError('That GSTIN');
        return tx.gstRegistration.update({
          where: { id: registrationId },
          data: { filingFrequency: input.filingFrequency },
          select: { id: true, gstin: true, filingFrequency: true },
        });
      },
    );
  }

  @Patch(':id')
  @RequirePermission('company:update')
  async update(
    @Param('id') id: string,
    @Body(zodBody(updateCompanySchema)) input: z.infer<typeof updateCompanySchema>,
  ) {
    const principal = this.principal();

    return this.db.withScope(
      { organizationId: principal.organizationId, companyId: id, userId: principal.userId },
      async (tx) => {
        const existing = await tx.company.findFirst({ where: { id }, select: { id: true } });
        if (!existing) throw new NotFoundError('That company');

        const company = await tx.company.update({
          where: { id },
          data: {
            ...(input.legalName !== undefined ? { legalName: input.legalName } : {}),
            ...(input.tradeName !== undefined ? { tradeName: input.tradeName } : {}),
            ...(input.industry !== undefined ? { industry: input.industry } : {}),
            ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
            ...(input.valuationMethod !== undefined ? { valuationMethod: input.valuationMethod } : {}),
            ...(input.roundingPolicy !== undefined ? { roundingPolicy: input.roundingPolicy } : {}),
            ...(input.branding !== undefined ? { branding: input.branding as never } : {}),
            updatedBy: principal.userId,
          },
          select: {
            id: true,
            legalName: true,
            tradeName: true,
            industry: true,
            timezone: true,
            valuationMethod: true,
            roundingPolicy: true,
            branding: true,
          },
        });

        return company;
      },
    );
  }

  /**
   * Numbering series.
   *
   * Editable, with one thing that is not: `nextNumber`. Rule 46 wants a
   * consecutive run within the financial year, and letting someone set the
   * counter by hand is how a gap or a duplicate appears in a series an officer
   * will later ask about. The prefix and padding are cosmetic and may change;
   * the sequence is not.
   */
  @Get(':id/numbering')
  @RequirePermission('company:read')
  async numbering(@Param('id') id: string) {
    const principal = this.principal();

    return this.db.withScope(
      { organizationId: principal.organizationId, companyId: id, userId: principal.userId },
      async (tx) => {
        const series = await tx.numberingSeries.findMany({
          orderBy: [{ kind: 'asc' }],
          select: {
            id: true,
            kind: true,
            prefix: true,
            suffix: true,
            padding: true,
            nextNumber: true,
            resetPolicy: true,
            isActive: true,
            financialYear: { select: { label: true } },
          },
        });

        return {
          items: series.map((s) => ({
            ...s,
            // BigInt does not survive JSON.
            nextNumber: Number(s.nextNumber),
            financialYear: s.financialYear.label,
            preview: `${s.prefix}${String(s.nextNumber).padStart(s.padding, '0')}${s.suffix}`,
          })),
        };
      },
    );
  }

  @Patch(':id/numbering/:seriesId')
  @RequirePermission('company:update')
  async updateNumbering(
    @Param('id') id: string,
    @Param('seriesId') seriesId: string,
    @Body(zodBody(updateSeriesSchema)) input: z.infer<typeof updateSeriesSchema>,
  ) {
    const principal = this.principal();

    return this.db.withScope(
      { organizationId: principal.organizationId, companyId: id, userId: principal.userId },
      async (tx) => {
        const series = await tx.numberingSeries.findFirst({
          where: { id: seriesId },
          select: { id: true, nextNumber: true },
        });
        if (!series) throw new NotFoundError('That numbering series');

        /**
         * Changing a prefix mid-year is legitimate — a company rebrands, a
         * branch opens — but it must not be done silently once documents carry
         * the old one, because two prefixes in one series look like two
         * series to anyone auditing it.
         */
        if (input.prefix !== undefined && series.nextNumber > 1n) {
          throw new ConflictError(
            'Documents have already been issued on this series, so its prefix cannot change ' +
              'mid-year. Change it at the start of the next financial year, when the series resets.',
          );
        }

        const updated = await tx.numberingSeries.update({
          where: { id: seriesId },
          data: {
            ...(input.prefix !== undefined ? { prefix: input.prefix } : {}),
            ...(input.suffix !== undefined ? { suffix: input.suffix } : {}),
            ...(input.padding !== undefined ? { padding: input.padding } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
          select: { id: true, prefix: true, suffix: true, padding: true, isActive: true },
        });

        return updated;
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
