import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/index.js';
import type { Principal } from '@vahi/contracts';
import { PrismaService } from '../../../kernel/db/prisma.service.js';
import { currentContext, currentPrincipal } from '../../../kernel/http/request-context.js';
import type { AuditPort, AuditRecord } from '../../../kernel/ports/audit.port.js';

/**
 * The hash-chained audit log.
 *
 * The chaining itself is done by a database trigger, not here: a record's
 * `prev_hash` and `hash` are computed inside the INSERT under an advisory lock,
 * so two concurrent writers cannot fork the chain and application code cannot
 * choose what gets hashed. All this service does is decide *what* to record and
 * make sure the recording never breaks the operation being recorded.
 */
@Injectable()
export class AuditService implements AuditPort {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditRecord): Promise<void> {
    const principal = currentPrincipal();
    const context = currentContext();
    const actor = entry.actor ?? {
      userId: principal?.userId ?? null,
      organizationId: principal?.organizationId ?? null,
      companyId: principal?.companyId ?? null,
      roles: principal?.roles ?? [],
    };

    try {
      await this.prisma.auditLog.create({
        data: {
          companyId: actor.companyId,
          organizationId: actor.organizationId,
          actorId: actor.userId,
          actorRoles: [...actor.roles],
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          before: this.redact(entry.before),
          after: this.redact(entry.after),
          reason: entry.reason ?? null,
          ip: context?.ip ?? null,
          userAgent: context?.userAgent ?? null,
          requestId: context?.requestId ?? null,
          // Filled by the chain trigger; the column is NOT NULL, so it needs a
          // placeholder that the BEFORE INSERT trigger then overwrites.
          hash: '',
        },
      });
    } catch (error) {
      /**
       * Deliberately swallowed. The alternative — letting an audit failure
       * propagate — turns a successfully posted invoice into a 500, and the
       * caller retries and posts it twice. A missing audit record is a serious
       * problem; a duplicated invoice caused by our handling of it is worse.
       * The nightly chain verification and this log line are how it surfaces.
       */
      this.logger.error(
        `AUDIT WRITE FAILED for ${entry.action} on ${entry.entityType}/${entry.entityId ?? '-'}: ` +
          `${(error as Error).message}`,
      );
    }
  }

  async recordDenial(input: {
    principal: Principal | null;
    permission: string;
    reason: string;
    path: string;
  }): Promise<void> {
    // SEC-2.6 — enough to investigate, nothing that would itself be a leak.
    this.logger.warn(
      `Denied ${input.permission} on ${input.path} for ` +
        `${input.principal?.userId ?? 'anonymous'}: ${input.reason}`,
    );

    await this.record({
      action: 'authorization:denied',
      entityType: 'endpoint',
      entityId: input.path,
      reason: input.reason,
      after: { permission: input.permission },
      actor: {
        userId: input.principal?.userId ?? null,
        organizationId: input.principal?.organizationId ?? null,
        companyId: input.principal?.companyId ?? null,
        roles: input.principal?.roles ?? [],
      },
    });
  }

  async verifyChain(
    fromId = 0n,
  ): Promise<Array<{ brokenAt: bigint; expected: string; stored: string }>> {
    const rows = await this.prisma.$queryRaw<
      Array<{ broken_at: bigint; expected_hash: string; stored_hash: string }>
    >`SELECT * FROM platform.verify_audit_chain(${fromId})`;

    return rows.map((r) => ({
      brokenAt: r.broken_at,
      expected: r.expected_hash,
      stored: r.stored_hash,
    }));
  }

  /**
   * SEC-6.8 applies to logs and traces, not to the audit log — an audit record
   * is *supposed* to hold before/after state, and stripping it would defeat the
   * purpose. What must never appear anywhere, audit log included, is a
   * credential: those are not evidence of what changed, they are the thing an
   * attacker came for.
   */
  private redact(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
    // Prisma distinguishes a SQL NULL from a JSON null on a nullable Json
    // column, so a bare `null` is ambiguous and it insists on a sentinel.
    if (value === undefined || value === null) return Prisma.DbNull;
    if (typeof value !== 'object') return value as Prisma.InputJsonValue;

    const SECRET = /^(password|passwordHash|newPassword|currentPassword|token|refreshToken|accessToken|secret|mfaSecret|totp|backupCode|credentials|apiKey|clientSecret)$/i;

    const walk = (input: unknown, depth = 0): unknown => {
      if (depth > 6 || input === null || typeof input !== 'object') return input;
      if (Array.isArray(input)) return input.map((item) => walk(item, depth + 1));

      const output: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
        output[key] = SECRET.test(key) ? '[redacted]' : walk(val, depth + 1);
      }
      return output;
    };

    return walk(value) as Prisma.InputJsonValue;
  }
}
