import type { Principal } from '@vahi/contracts';

/**
 * The audit trail, stated as a port (SEC-7.1 … SEC-7.6).
 *
 * Every create, update, delete, export, login, permission change, unlock and
 * portal submission writes a record. The records are append-only and
 * hash-chained, so an alteration is detectable; no tenant role, including
 * Owner, can edit them, and neither can platform staff — the grant does not
 * exist.
 *
 * The port lives in the kernel so the interceptor can depend on it without the
 * kernel importing a module; the `audit` module supplies the implementation.
 */
export interface AuditRecord {
  /** `invoice:post`, `auth:login`, `party:create` — subject and verb. */
  readonly action: string;
  readonly entityType: string;
  readonly entityId?: string | null;
  /** State before the change. Omit for creates. */
  readonly before?: unknown;
  /** State after. Omit for deletes. */
  readonly after?: unknown;
  /** Why, where a reason is required — an unlock, an override, an export. */
  readonly reason?: string | null;
  /** Overrides the ambient principal, for events that precede one (a login). */
  readonly actor?: {
    readonly userId: string | null;
    readonly organizationId: string | null;
    readonly companyId: string | null;
    readonly roles: readonly string[];
  };
}

export interface AuditPort {
  /**
   * Writes one record. Never throws into the caller: an audit failure must be
   * loud in the logs and must not turn a successful invoice into a 500 — the
   * document is already posted, and refusing to acknowledge it would be worse
   * than the missing record.
   */
  record(entry: AuditRecord): Promise<void>;

  /** Denials get their own entry point because they carry no successful state. */
  recordDenial(input: {
    principal: Principal | null;
    permission: string;
    reason: string;
    path: string;
  }): Promise<void>;

  /** SEC-7.5 — chain integrity, verified nightly. A break is a P1. */
  verifyChain(fromId?: bigint): Promise<Array<{ brokenAt: bigint; expected: string; stored: string }>>;
}

export const AUDIT_PORT = Symbol('AUDIT_PORT');

/**
 * Verbs that change something. Used by the interceptor to decide whether a
 * request is worth a record — a GET that returns a list is not, an export is.
 */
export const AUDITED_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
