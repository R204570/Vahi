/**
 * identity · PUBLIC CONTRACT
 *
 * Owned tables: platform.users, platform.sessions, platform.mfa_backup_codes,
 * platform.otp_challenges.
 *
 * Other modules never touch a session row. They ask through this port, which is
 * why the session table can gain a column, change its rotation strategy or move
 * behind a cache without anything outside identity noticing.
 */

export interface SessionPort {
  /**
   * Re-scopes a live session to a different company.
   *
   * The caller must have already established that the principal may see that
   * company; this port changes the scope, it does not authorise it. Keeping the
   * two separate is deliberate — SEC-4.2 says tenant scope comes from the
   * verified session, and this is the single place a session's scope may move.
   */
  setActiveCompany(sessionId: string, companyId: string): Promise<void>;

  revoke(sessionId: string, reason: string): Promise<void>;

  revokeAllForUser(userId: string, reason: string, except?: string): Promise<number>;

  isLive(sessionId: string): Promise<boolean>;
}

export const SESSION_PORT = Symbol('SESSION_PORT');
export const IDENTITY_MODULE = 'identity';
