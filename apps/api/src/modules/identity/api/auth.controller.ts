import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  mfaEnrolConfirmSchema,
  registerSchema,
  resetPasswordSchema,
  type AuthContext,
} from '@vahi/contracts';
import type { Request, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../../../kernel/config/env.js';
import { Inject } from '@nestjs/common';
import { PrismaService } from '../../../kernel/db/prisma.service.js';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import {
  ACCESS_COOKIE,
  CSRF_COOKIE,
  Public,
  REFRESH_COOKIE,
  RequirePermission,
} from '../../../kernel/http/auth.guard.js';
import { CsrfExempt } from '../../../kernel/http/csrf.guard.js';
import { RATE_LIMITS, RateLimit } from '../../../kernel/http/rate-limit.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { AUDIT_PORT, type AuditPort } from '../../../kernel/ports/audit.port.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';
import { AuthService } from '../application/auth.service.js';
import { PasswordResetService } from '../application/password-reset.service.js';
import { SessionService, type IssuedSession } from '../application/session.service.js';

@Controller('api/v1/auth')
export class AuthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly prisma: PrismaService,
    private readonly db: TenantDb,
    @Inject(AUDIT_PORT) private readonly audit: AuditPort,
    private readonly reset: PasswordResetService,
  ) {}

  @Public()
  @CsrfExempt()
  @RateLimit(RATE_LIMITS.auth)
  @Post('register')
  async register(
    @Body(zodBody(registerSchema)) input: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.auth.register(input as never, this.device(req));
    this.setCookies(res, session);

    // The interceptor cannot attribute this one: there was no principal when
    // the request arrived, so the actor has to be supplied explicitly.
    await this.audit.record({
      action: 'auth:register',
      entityType: 'user',
      entityId: session.sessionId,
      after: { email: (input as { email: string }).email },
      actor: { userId: null, organizationId: null, companyId: null, roles: [] },
    });

    return { ok: true };
  }

  @Public()
  @CsrfExempt()
  @RateLimit(RATE_LIMITS.auth)
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(zodBody(loginSchema)) input: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(input as never, this.device(req));

    if (result.outcome === 'mfa_required') {
      // No session yet — the second factor has not been presented.
      return { outcome: 'mfa_required' };
    }
    if (result.outcome === 'locked') {
      res.setHeader('Retry-After', String(result.retryAfterSeconds ?? 60));
      throw new UnauthorizedException(
        'Too many attempts. Please wait a few minutes before trying again.',
      );
    }

    this.setCookies(res, result.session!);

    await this.audit.record({
      action: 'auth:login',
      entityType: 'session',
      entityId: result.session!.sessionId,
      after: { outcome: 'authenticated' },
      actor: { userId: result.userId ?? null, organizationId: null, companyId: null, roles: [] },
    });

    return { outcome: 'authenticated' };
  }

  /**
   * TR-5.x — refresh is deliberately public: the caller cannot have a valid
   * access token, that is why they are here. The refresh cookie is the credential.
   */
  @Public()
  @CsrfExempt()
  @RateLimit(RATE_LIMITS.auth)
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req as Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE];
    if (!token) throw new UnauthenticatedError('Please sign in again.');

    const session = await this.sessions.rotate(token, this.device(req));
    this.setCookies(res, session);
    return { ok: true };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const principal = currentPrincipal();
    if (principal) {
      await this.sessions.revoke(principal.sessionId, 'user_logout');
      await this.audit.record({
        action: 'auth:logout',
        entityType: 'session',
        entityId: principal.sessionId,
      });
    }
    this.clearCookies(res);
  }

  /**
   * Always 204, whether or not the address has an account (see the service).
   * Rate limited per IP, because an endpoint that sends mail on request is one
   * an attacker will happily use to send a great deal of mail.
   */
  @Public()
  @CsrfExempt()
  @RateLimit({ limit: 5, windowSeconds: 900, byIp: true })
  @Post('forgot-password')
  @HttpCode(204)
  async forgotPassword(@Body(zodBody(forgotPasswordSchema)) input: { email: string }) {
    await this.reset.request(input.email);
    await this.audit.record({
      action: 'auth:password_reset_requested',
      entityType: 'user',
      // The address is not recorded: an audit record naming who forgot their
      // password is a list of accounts worth attacking.
      actor: { userId: null, organizationId: null, companyId: null, roles: [] },
    });
  }

  /** Whether a reset link is still live, so the form can say so up front. */
  @Public()
  @CsrfExempt()
  @RateLimit(RATE_LIMITS.auth)
  @Get('reset-password/check')
  async checkResetToken(@Query('token') token?: string) {
    return { valid: token ? await this.reset.isTokenValid(token) : false };
  }

  @Public()
  @CsrfExempt()
  @RateLimit(RATE_LIMITS.auth)
  @Post('reset-password')
  @HttpCode(204)
  async resetPassword(
    @Body(zodBody(resetPasswordSchema)) input: { token: string; newPassword: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.reset.reset(input.token, input.newPassword);
    // Every session was revoked, including any this browser held.
    this.clearCookies(res);

    await this.audit.record({
      action: 'auth:password_reset',
      entityType: 'user',
      actor: { userId: null, organizationId: null, companyId: null, roles: [] },
    });
  }

  /** The bootstrap call the app shell makes on load. */
  @Get('context')
  @RequirePermission('company:read')
  async context(): Promise<AuthContext> {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();

    const [user, organization, companies] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: principal.userId },
        select: { id: true, email: true, fullName: true, mfaEnabled: true, locale: true },
      }),
      this.prisma.organization.findUniqueOrThrow({
        where: { id: principal.organizationId },
        select: { legalName: true },
      }),
      // Scoped, or row-level security returns no companies at all.
      this.db.withScope(
        {
          organizationId: principal.organizationId,
          companyId: principal.companyId,
          userId: principal.userId,
        },
        (tx) =>
          tx.company.findMany({
            where: { organizationId: principal.organizationId, archivedAt: null },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              legalName: true,
              tradeName: true,
              entityType: true,
              booksBeginOn: true,
              branding: true,
              gstRegistrations: {
                where: { isPrimary: true },
                select: { gstin: true, stateCode: true },
                take: 1,
              },
            },
          }),
      ),
    ]);

    return {
      user,
      organizationId: principal.organizationId,
      organizationName: organization.legalName,
      companies: companies.map((c) => ({
        id: c.id,
        legalName: c.legalName,
        tradeName: c.tradeName,
        entityType: c.entityType,
        primaryGstin: c.gstRegistrations[0]?.gstin ?? null,
        stateCode: c.gstRegistrations[0]?.stateCode ?? null,
        booksBeginOn: c.booksBeginOn.toISOString().slice(0, 10),
        branding: c.branding as Record<string, unknown>,
      })),
      activeCompanyId: principal.companyId,
      roles: [...principal.roles],
      permissions: [...principal.permissions],
      isReadOnly: principal.isReadOnly,
    };
  }

  @Post('mfa/begin')
  @RequirePermission('company:read')
  async beginMfa() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { email: true },
    });
    return this.auth.beginMfaEnrolment(principal.userId, user.email);
  }

  @Post('mfa/confirm')
  @RequirePermission('company:read')
  async confirmMfa(@Body(zodBody(mfaEnrolConfirmSchema)) input: { totp: string }) {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();

    const backupCodes = await this.auth.confirmMfaEnrolment(
      principal.userId,
      input.totp,
      principal.sessionId,
    );
    // SEC-1.4 — the only time these are ever readable.
    return { backupCodes };
  }

  @Post('password')
  @RequirePermission('company:read')
  @HttpCode(204)
  async changePassword(
    @Body(zodBody(changePasswordSchema))
    input: { currentPassword: string; newPassword: string },
  ) {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();

    await this.auth.changePassword(
      principal.userId,
      input.currentPassword,
      input.newPassword,
      principal.sessionId,
    );
  }

  @Get('devices')
  @RequirePermission('company:read')
  async devices() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    return this.sessions.listDevices(principal.userId);
  }

  // -------------------------------------------------------------------------

  private device(req: Request) {
    return {
      fingerprint: AuthService.deviceFingerprint(req.header('user-agent'), req.ip),
      label: req.header('user-agent')?.slice(0, 120) ?? null,
      ip: req.ip ?? null,
      userAgent: req.header('user-agent') ?? null,
    };
  }

  /**
   * SEC-1.8 — HttpOnly, Secure, SameSite=Lax, host-prefixed.
   *
   * `__Host-` requires Secure, which browsers only honour over HTTPS, so the
   * prefix is applied in production only. Dev over http would otherwise silently
   * fail to set the cookie at all, which is a confusing hour to spend.
   */
  private setCookies(res: Response, session: IssuedSession): void {
    const secure = this.config.isProduction;
    const prefix = secure ? '__Host-' : '';

    const base = {
      httpOnly: true,
      secure,
      sameSite: 'lax' as const,
      path: '/',
    };

    res.cookie(`${prefix}${ACCESS_COOKIE}`, session.accessToken, { ...base, maxAge: 15 * 60_000 });
    res.cookie(`${prefix}${REFRESH_COOKIE}`, session.refreshToken, {
      ...base,
      maxAge: session.expiresAt.getTime() - Date.now(),
      // The refresh token is only ever presented to one endpoint.
      path: '/api/v1/auth',
    });
    // SEC-3.5 — the CSRF half of a double-submit pair, so it is readable by script.
    res.cookie(`${prefix}${CSRF_COOKIE}`, session.csrfToken, {
      ...base,
      httpOnly: false,
    });
  }

  private clearCookies(res: Response): void {
    const prefix = this.config.isProduction ? '__Host-' : '';
    res.clearCookie(`${prefix}${ACCESS_COOKIE}`, { path: '/' });
    res.clearCookie(`${prefix}${REFRESH_COOKIE}`, { path: '/api/v1/auth' });
    res.clearCookie(`${prefix}${CSRF_COOKIE}`, { path: '/' });
  }
}
