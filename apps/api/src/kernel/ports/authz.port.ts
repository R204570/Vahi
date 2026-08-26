import type { Action, PermissionId, Principal } from '@vahi/contracts';

/**
 * Authorisation, stated as a port.
 *
 * SEC-2.2 — authorisation is evaluated by one policy engine, and ad-hoc
 * `if (user.role === 'owner')` checks are prohibited and fail lint. That is only
 * enforceable if there is exactly one thing to call, which is this.
 *
 * The port lives in the kernel so the request guard can depend on it without
 * the kernel importing a module; the `authorization` module supplies the
 * implementation at boot.
 */
export interface AuthzPort {
  /**
   * Builds the principal for a request from the verified token claims.
   * SEC-2.1 — every request resolves `{ user, org, company, branch[], roles[],
   * entitlements[] }`, and none of it comes from a request parameter.
   */
  resolvePrincipal(input: {
    userId: string;
    organizationId: string;
    companyId: string | null;
    sessionId: string;
  }): Promise<Principal | null>;

  /** The single authorisation question. */
  can(principal: Principal, permission: PermissionId): boolean;

  /**
   * Scoped variant: the permission must also be granted for this company, and
   * for this voucher type where the grant is narrowed to particular ones
   * (SEC-2.3).
   */
  canInScope(
    principal: Principal,
    permission: PermissionId,
    scope: { companyId?: string | null; branchId?: string | null; voucherType?: string | null },
  ): boolean;

  /** SEC-2.6 — every denial is recorded with principal, resource, action and reason. */
  recordDenial(input: {
    principal: Principal | null;
    permission: string;
    reason: string;
    path: string;
  }): Promise<void>;
}

export const AUTHZ_PORT = Symbol('AUTHZ_PORT');

/** Verb helper so call sites read as prose: `permission('invoice', 'post')`. */
export function permission(subject: string, action: Action): PermissionId {
  return `${subject}:${action}` as PermissionId;
}
