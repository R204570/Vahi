import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@vahi/contracts';
import { Prisma } from '../../../generated/prisma/index.js';
import { PrismaService } from './prisma.service.js';

/**
 * A Prisma client already scoped to one tenant, inside one transaction.
 * Repositories receive this; they never receive the raw client.
 */
export type TenantClient = Omit<
  Prisma.TransactionClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>;

export interface TenantScope {
  readonly organizationId: string;
  readonly companyId: string | null;
  readonly userId: string | null;
}

export class MissingTenantScopeError extends Error {
  constructor() {
    super(
      'A tenant-scoped operation ran without a company in scope. This is a bug: ' +
        'the scope comes from the verified token, never from the request.',
    );
    this.name = 'MissingTenantScopeError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantDb {
  private readonly logger = new Logger(TenantDb.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Runs `work` inside a transaction whose row-level security scope is set from
   * the caller's verified identity.
   *
   * `set_config(..., true)` makes the setting transaction-local. That matters
   * more than it looks: connections are pooled, so a session-level GUC would
   * outlive the request and leak one tenant's scope into the next request that
   * happened to reuse the connection. Transaction-local scope cannot bleed —
   * it is discarded at COMMIT or ROLLBACK whatever happens (SEC-4.3).
   */
  async withScope<T>(
    scope: TenantScope,
    work: (tx: TenantClient) => Promise<T>,
    options: { isolation?: Prisma.TransactionIsolationLevel; timeoutMs?: number } = {},
  ): Promise<T> {
    this.assertUuid(scope.organizationId, 'organizationId');
    if (scope.companyId) this.assertUuid(scope.companyId, 'companyId');
    if (scope.userId) this.assertUuid(scope.userId, 'userId');

    return this.prisma.$transaction(
      async (tx) => {
        // Parameterised, so a scope value can never be concatenated into SQL.
        await tx.$executeRaw`SELECT set_config('app.organization_id', ${scope.organizationId}, true)`;
        await tx.$executeRaw`SELECT set_config('app.company_id', ${scope.companyId ?? ''}, true)`;
        await tx.$executeRaw`SELECT set_config('app.user_id', ${scope.userId ?? ''}, true)`;
        return work(tx);
      },
      {
        isolationLevel: options.isolation ?? Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: options.timeoutMs ?? 15_000,
        maxWait: 5_000,
      },
    );
  }

  /** The common case: a request that already has a company in scope. */
  async withCompany<T>(
    principal: Pick<Principal, 'organizationId' | 'companyId' | 'userId'>,
    work: (tx: TenantClient) => Promise<T>,
    options: { isolation?: Prisma.TransactionIsolationLevel; timeoutMs?: number } = {},
  ): Promise<T> {
    if (!principal.companyId) throw new MissingTenantScopeError();
    return this.withScope(
      {
        organizationId: principal.organizationId,
        companyId: principal.companyId,
        userId: principal.userId,
      },
      work,
      options,
    );
  }

  /**
   * TR-4.1.2 — posting runs SERIALIZABLE, covering number allocation, the
   * journal write, stock movement and the outbox insert as one atomic unit.
   * Serialization failures are retried, because under SERIALIZABLE they are
   * expected rather than exceptional.
   */
  async posting<T>(
    principal: Pick<Principal, 'organizationId' | 'companyId' | 'userId'>,
    work: (tx: TenantClient) => Promise<T>,
    retries = 3,
  ): Promise<T> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await this.withCompany(principal, work, {
          isolation: Prisma.TransactionIsolationLevel.Serializable,
          timeoutMs: 30_000,
        });
      } catch (error) {
        lastError = error;
        if (!isSerializationFailure(error) || attempt === retries) throw error;
        const backoff = 25 * 2 ** attempt + Math.random() * 25;
        this.logger.debug(
          `Serialization conflict while posting; retrying in ${Math.round(backoff)}ms ` +
            `(attempt ${attempt + 1}/${retries})`,
        );
        await new Promise((resolve) => setTimeout(resolve, backoff));
      }
    }
    throw lastError;
  }

  /**
   * Identity work that legitimately precedes a tenant scope — finding a user by
   * email during login, for instance. Confined to tables that carry no
   * company_id, and callable only from the identity module.
   */
  async unscoped<T>(work: (client: PrismaService) => Promise<T>): Promise<T> {
    return work(this.prisma);
  }

  private assertUuid(value: string, field: string): void {
    if (!UUID.test(value)) {
      throw new Error(`Tenant scope field "${field}" is not a UUID. Refusing to open a transaction.`);
    }
  }
}

/** 40001 serialization_failure, 40P01 deadlock_detected. */
export function isSerializationFailure(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  if (code === '40001' || code === '40P01') return true;
  const meta = (error as { meta?: { code?: string } })?.meta?.code;
  return meta === '40001' || meta === '40P01';
}
