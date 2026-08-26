import { Injectable, Logger } from '@nestjs/common';
import { financialYearOf, type EntityType } from '@vahi/contracts';
import type { TenantClient } from '../../kernel/db/tenant-db.service.js';
import { EVENTS, OutboxService } from '../../kernel/outbox/outbox.service.js';
import { SEED_ACCOUNTS, SEED_GROUPS } from './chart-of-accounts.seed.js';

export interface ProvisionCompanyInput {
  readonly organizationId: string;
  readonly legalName: string;
  readonly tradeName?: string | null;
  readonly entityType: EntityType;
  readonly industry?: string | null;
  readonly booksBeginOn: string;
  readonly timezone?: string;
  readonly actorId: string;
}

export interface ProvisionedCompany {
  readonly companyId: string;
  readonly financialYearId: string;
  readonly accountCount: number;
}

/**
 * Composition, not a module.
 *
 * Provisioning spans tenancy (the company and its financial years) and the
 * accounting side (the chart of accounts). Architecture §5 rule 1 forbids a
 * platform module from depending on a domain one, so this orchestration lives
 * above both rather than inside either — which is where a use case that needs
 * two modules belongs anyway.
 *
 * Everything a company needs before its first invoice: the company row, the
 * financial years its books span, and a full chart of accounts.
 *
 * This runs as one transaction. A half-provisioned company — one with a
 * financial year but no CGST account — would fail at the least helpful moment,
 * which is when the user is trying to save their first invoice.
 */
@Injectable()
export class CompanyProvisioner {
  private readonly logger = new Logger(CompanyProvisioner.name);

  constructor(private readonly outbox: OutboxService) {}

  async provision(tx: TenantClient, input: ProvisionCompanyInput): Promise<ProvisionedCompany> {
    const company = await tx.company.create({
      data: {
        organizationId: input.organizationId,
        legalName: input.legalName,
        tradeName: input.tradeName ?? null,
        entityType: input.entityType as never,
        industry: input.industry ?? null,
        booksBeginOn: new Date(input.booksBeginOn),
        timezone: input.timezone ?? 'Asia/Kolkata',
        createdBy: input.actorId,
        updatedBy: input.actorId,
      },
      select: { id: true },
    });

    /**
     * Provisioning is the one operation that legitimately crosses from
     * organization scope into company scope: the financial years and the chart
     * of accounts are company-scoped rows for a company that did not exist a
     * statement ago, so row-level security would — correctly — refuse them.
     *
     * Narrowing the scope here is safe in a way that accepting a company id
     * from a request never is: the id comes from the row we just inserted
     * inside this transaction, and `set_config(..., true)` unwinds with it if
     * anything below fails.
     */
    await tx.$executeRaw`SELECT set_config('app.company_id', ${company.id}, true)`;

    const financialYearId = await this.seedFinancialYears(tx, company.id, input.booksBeginOn);
    const accountCount = await this.seedChartOfAccounts(tx, company.id);

    await this.outbox.emit(tx, {
      type: EVENTS.CompanyProvisioned,
      version: 1,
      aggregateType: 'company',
      aggregateId: company.id,
      companyId: company.id,
      payload: { companyId: company.id, legalName: input.legalName, financialYearId },
      metadata: { actorId: input.actorId },
    });

    this.logger.log(`Provisioned "${input.legalName}" with ${accountCount} accounts`);
    return { companyId: company.id, financialYearId, accountCount };
  }

  /**
   * Books usually begin part-way through a financial year, and users expect to
   * post into next year the day it starts. Creating the current year plus the
   * next two removes a support ticket every April.
   */
  private async seedFinancialYears(
    tx: TenantClient,
    companyId: string,
    booksBeginOn: string,
  ): Promise<string> {
    const first = financialYearOf(booksBeginOn);
    let currentId = '';

    for (let offset = 0; offset <= 2; offset++) {
      const fy = financialYearOf(`${first.startYear + offset}-04-01`);
      const created = await tx.financialYear.create({
        data: {
          companyId,
          label: fy.label,
          startsOn: new Date(fy.startsOn),
          endsOn: new Date(fy.endsOn),
          status: 'open',
        },
        select: { id: true },
      });
      if (offset === 0) currentId = created.id;
    }
    return currentId;
  }

  private async seedChartOfAccounts(tx: TenantClient, companyId: string): Promise<number> {
    const groupIds = new Map<string, string>();

    // Parents before children, so a child always finds its parent id.
    const ordered = [...SEED_GROUPS].sort((a, b) => {
      if (!a.parent && b.parent) return -1;
      if (a.parent && !b.parent) return 1;
      return a.sortOrder - b.sortOrder;
    });

    for (const group of ordered) {
      const created = await tx.accountGroup.create({
        data: {
          companyId,
          name: group.name,
          nature: group.nature,
          schedule3Head: group.schedule3Head,
          parentId: group.parent ? (groupIds.get(group.parent) ?? null) : null,
          sortOrder: group.sortOrder,
          isSystem: true,
        },
        select: { id: true },
      });
      groupIds.set(group.name, created.id);
    }

    await tx.ledgerAccount.createMany({
      data: SEED_ACCOUNTS.map((account) => ({
        companyId,
        groupId: groupIds.get(account.group)!,
        code: account.code,
        name: account.name,
        accountKind: account.kind,
        isSystem: account.isSystem,
      })),
    });

    return SEED_ACCOUNTS.length;
  }
}
