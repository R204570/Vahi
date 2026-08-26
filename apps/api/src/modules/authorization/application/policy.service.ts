import { Injectable, Logger } from '@nestjs/common';
import type { PermissionId, Principal } from '@vahi/contracts';
import { Inject } from '@nestjs/common';
import { PrismaService } from '../../../kernel/db/prisma.service.js';
import { PermissionRegistry } from '../../../kernel/registry/permission.registry.js';
import { AUDIT_PORT, type AuditPort } from '../../../kernel/ports/audit.port.js';
import type { AuthzPort } from '../../../kernel/ports/authz.port.js';

/**
 * The policy engine — the only place in the system that answers "may they?".
 *
 * The `no-role-checks` lint rule exists to keep it that way: an inline
 * `user.role === 'owner'` somewhere in a controller is invisible to the
 * permission registry, cannot be audited, and drifts from whatever this file
 * decides. There is one question and one answerer.
 */
@Injectable()
export class PolicyService implements AuthzPort {
  private readonly logger = new Logger(PolicyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionRegistry,
    @Inject(AUDIT_PORT) private readonly audit: AuditPort,
  ) {}

  async resolvePrincipal(input: {
    userId: string;
    organizationId: string;
    companyId: string | null;
    sessionId: string;
  }): Promise<Principal | null> {
    // The session must still be live. SEC-2.8 gives revocation a 60-second
    // budget; checking on every request spends none of it.
    const session = await this.prisma.session.findFirst({
      where: { id: input.sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { activeCompanyId: true },
    });
    if (!session) return null;

    const membership = await this.prisma.membership.findFirst({
      where: {
        userId: input.userId,
        organizationId: input.organizationId,
        status: 'active',
      },
      select: {
        id: true,
        roleAssignments: {
          where: { revokedAt: null },
          select: {
            companyId: true,
            branchId: true,
            voucherTypes: true,
            role: {
              select: {
                key: true,
                isReadOnly: true,
                permissions: { select: { permission: true } },
              },
            },
          },
        },
      },
    });
    if (!membership) return null;

    const companyId = session.activeCompanyId ?? input.companyId;

    // Only assignments that apply to the company in scope. A NULL company_id on
    // an assignment means "every company in the organization".
    const applicable = membership.roleAssignments.filter(
      (a) => a.companyId === null || a.companyId === companyId,
    );

    const roles = [...new Set(applicable.map((a) => a.role.key))];
    const isReadOnly = applicable.length > 0 && applicable.every((a) => a.role.isReadOnly);

    const granted = applicable.flatMap((a) =>
      a.role.permissions.map((p) => p.permission as PermissionId),
    );

    /**
     * The Owner role is defined by capability, not by a special case in code:
     * it holds every permission the enabled modules registered. That means a
     * newly installed module's permissions reach the Owner without anyone
     * editing a list — and that disabling a module removes them again.
     */
    const effective = roles.includes('owner')
      ? new Set(this.permissions.all().map((p) => p.id))
      : this.permissions.expand(granted);

    const final = isReadOnly ? this.permissions.filterForReadOnly(effective) : effective;

    const branchIds = applicable
      .map((a) => a.branchId)
      .filter((b): b is string => b !== null);

    return {
      userId: input.userId,
      organizationId: input.organizationId,
      companyId,
      branchIds,
      roles,
      permissions: [...final],
      entitlements: [],
      isReadOnly,
      sessionId: input.sessionId,
    };
  }

  can(principal: Principal, permission: PermissionId): boolean {
    return principal.permissions.includes(permission);
  }

  canInScope(
    principal: Principal,
    permission: PermissionId,
    scope: { companyId?: string | null; branchId?: string | null; voucherType?: string | null },
  ): boolean {
    if (!this.can(principal, permission)) return false;

    // A principal can only act inside the company its token was scoped to.
    if (scope.companyId && principal.companyId && scope.companyId !== principal.companyId) {
      return false;
    }

    if (scope.branchId && principal.branchIds.length > 0) {
      if (!principal.branchIds.includes(scope.branchId)) return false;
    }

    // SEC-2.4 — a read-only principal never holds a mutating permission, checked
    // here as well as when the principal was built. Two cheap checks beat one
    // that someone later removes.
    const definition = this.permissions.get(permission);
    if (principal.isReadOnly && definition?.mutating) return false;

    return true;
  }

  /** Delegated: the audit module owns how a record is written and chained. */
  async recordDenial(input: {
    principal: Principal | null;
    permission: string;
    reason: string;
    path: string;
  }): Promise<void> {
    await this.audit.recordDenial(input);
  }
}
