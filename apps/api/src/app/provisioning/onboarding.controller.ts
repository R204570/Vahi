import { Body, Controller, Inject, Post } from '@nestjs/common';
import { onboardingCompanySchema } from '@vahi/contracts';
import { TenantDb } from '../../kernel/db/tenant-db.service.js';
import { UnauthenticatedError } from '../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../kernel/http/request-context.js';
import { zodBody } from '../../kernel/http/zod.pipe.js';
import { SESSION_PORT, type SessionPort } from '../../modules/identity/contracts/index.js';
import { CompanyProvisioner } from './company-provisioner.service.js';

/**
 * Creating a company lives at the composition layer, not inside `tenancy`.
 *
 * The operation spans two modules — tenancy owns the company row, the
 * accounting side owns the chart of accounts — and Architecture §5 rule 1
 * forbids the platform module from reaching across. A use case that needs two
 * modules belongs above both of them, which is here.
 */
@Controller('api/v1/companies')
export class OnboardingController {
  constructor(
    private readonly db: TenantDb,
    private readonly provisioner: CompanyProvisioner,
    @Inject(SESSION_PORT) private readonly sessions: SessionPort,
  ) {}

  @Post()
  @RequirePermission('company:create')
  async create(@Body(zodBody(onboardingCompanySchema)) input: Record<string, unknown>) {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();

    // One transaction: a company with financial years but no CGST account would
    // fail at the worst possible moment, which is the user's first invoice.
    const provisioned = await this.db.withScope(
      { organizationId: principal.organizationId, companyId: null, userId: principal.userId },
      (tx) =>
        this.provisioner.provision(tx, {
          organizationId: principal.organizationId,
          legalName: input.legalName as string,
          tradeName: (input.tradeName as string | undefined) ?? null,
          entityType: input.entityType as never,
          industry: (input.industry as string | undefined) ?? null,
          booksBeginOn: input.booksBeginOn as string,
          timezone: (input.timezone as string | undefined) ?? 'Asia/Kolkata',
          actorId: principal.userId,
        }),
    );

    // The user is now working in the company they just made.
    await this.sessions.setActiveCompany(principal.sessionId, provisioned.companyId);
    return provisioned;
  }
}
