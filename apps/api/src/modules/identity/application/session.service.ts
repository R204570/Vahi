import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { APP_CONFIG, type AppConfig } from '../../../kernel/config/env.js';
import { PrismaService } from '../../../kernel/db/prisma.service.js';
import { UnauthenticatedError } from '../../../kernel/errors/domain-error.js';

export interface IssuedSession {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly sessionId: string;
  readonly expiresAt: Date;
  readonly csrfToken: string;
}

export interface DeviceInfo {
  readonly fingerprint: string;
  readonly label?: string | null;
  readonly ip?: string | null;
  readonly userAgent?: string | null;
}

/**
 * Session issuance and refresh-token rotation.
 *
 * SEC-1.7 — access tokens last 15 minutes; refresh tokens rotate on every use,
 * are bound to a device fingerprint, and **reuse of a rotated token revokes the
 * entire family**. That last rule is what makes theft survivable: a stolen
 * refresh token is only useful until the real user's browser next refreshes, at
 * which point one of the two presents a token that has already been spent and
 * the whole family dies.
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async issue(input: {
    userId: string;
    organizationId: string;
    companyId: string | null;
    device: DeviceInfo;
    trustDevice?: boolean;
    family?: string;
  }): Promise<IssuedSession> {
    const refreshToken = randomBytes(48).toString('base64url');
    const family = input.family ?? crypto.randomUUID();
    const expiresAt = new Date(Date.now() + this.refreshTtlMs());

    const session = await this.prisma.session.create({
      data: {
        userId: input.userId,
        refreshTokenHash: this.hash(refreshToken),
        tokenFamily: family,
        deviceFingerprint: input.device.fingerprint,
        deviceLabel: input.device.label ?? null,
        ip: input.device.ip ?? null,
        userAgent: input.device.userAgent ?? null,
        activeCompanyId: input.companyId,
        expiresAt,
        // SEC-1.10 — "trust this device for 30 days" is a bounded, revocable grant.
        trustedUntil: input.trustDevice ? new Date(Date.now() + 30 * 86_400_000) : null,
      },
      select: { id: true },
    });

    const accessToken = await this.jwt.signAsync(
      {
        sub: input.userId,
        org: input.organizationId,
        company: input.companyId,
        sid: session.id,
      },
      { expiresIn: this.config.crypto.accessTtl },
    );

    return {
      accessToken,
      refreshToken,
      sessionId: session.id,
      expiresAt,
      csrfToken: randomBytes(24).toString('base64url'),
    };
  }

  /**
   * Rotate. The presented token is spent, a new one is issued, and the family
   * carries over so a later replay of the old one can be recognised.
   */
  async rotate(presented: string, device: DeviceInfo): Promise<IssuedSession> {
    const hash = this.hash(presented);

    const session = await this.prisma.session.findFirst({
      where: { refreshTokenHash: hash },
      select: {
        id: true,
        userId: true,
        tokenFamily: true,
        deviceFingerprint: true,
        activeCompanyId: true,
        revokedAt: true,
        expiresAt: true,
        trustedUntil: true,
      },
    });

    if (!session) throw new UnauthenticatedError('Please sign in again.');

    if (session.revokedAt) {
      /**
       * A revoked token being presented means someone still holds a copy that
       * was already spent — either the legitimate user replaying after a
       * network retry, or an attacker. We cannot tell which, so we assume the
       * worse case and kill every session in the family (SEC-1.7).
       */
      await this.revokeFamily(session.tokenFamily, 'refresh_token_reuse');
      this.logger.error(
        `Refresh token reuse detected for user ${session.userId}; family ${session.tokenFamily} revoked`,
      );
      throw new UnauthenticatedError('For your security, you have been signed out everywhere.');
    }

    if (session.expiresAt < new Date()) {
      throw new UnauthenticatedError('Your session has expired. Please sign in again.');
    }

    if (!this.fingerprintMatches(session.deviceFingerprint, device.fingerprint)) {
      await this.revokeFamily(session.tokenFamily, 'device_mismatch');
      throw new UnauthenticatedError('Please sign in again.');
    }

    const membership = await this.prisma.membership.findFirst({
      where: { userId: session.userId, status: 'active' },
      select: { organizationId: true },
    });
    if (!membership) throw new UnauthenticatedError('Your access has been removed.');

    // Spend the old one first: if issuing the new one fails, no live token is left behind.
    await this.prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date(), revokedReason: 'rotated' },
    });

    return this.issue({
      userId: session.userId,
      organizationId: membership.organizationId,
      companyId: session.activeCompanyId,
      device,
      family: session.tokenFamily,
      trustDevice: session.trustedUntil !== null && session.trustedUntil > new Date(),
    });
  }

  async revoke(sessionId: string, reason: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }

  async revokeFamily(family: string, reason: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { tokenFamily: family, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }

  /**
   * SEC-1.9 — a password, email, 2FA or role change terminates every other
   * session. `except` keeps the one that made the change alive so the user is
   * not signed out by their own action.
   */
  async revokeAllForUser(userId: string, reason: string, except?: string): Promise<number> {
    const result = await this.prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(except ? { NOT: { id: except } } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  async isLive(sessionId: string): Promise<boolean> {
    const session = await this.prisma.session.findFirst({
      where: { id: sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    return session !== null;
  }

  /** SEC-1.10 — the device list is user-visible and individually revocable. */
  async listDevices(userId: string) {
    return this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { issuedAt: 'desc' },
      select: {
        id: true,
        deviceLabel: true,
        ip: true,
        userAgent: true,
        issuedAt: true,
        trustedUntil: true,
      },
    });
  }

  async setActiveCompany(sessionId: string, companyId: string): Promise<void> {
    await this.prisma.session.update({
      where: { id: sessionId },
      data: { activeCompanyId: companyId },
    });
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private fingerprintMatches(stored: string, presented: string): boolean {
    const a = Buffer.from(stored);
    const b = Buffer.from(presented);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private refreshTtlMs(): number {
    const ttl = this.config.crypto.refreshTtl;
    const match = ttl.match(/^(\d+)([smhd])$/);
    if (!match) return 30 * 86_400_000;
    const value = Number(match[1]);
    const unit = match[2];
    const multiplier = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
    return value * multiplier;
  }
}
