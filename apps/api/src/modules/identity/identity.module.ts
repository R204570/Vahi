import { Module, type OnModuleInit } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { APP_CONFIG, type AppConfig } from '../../kernel/config/env.js';
import {
  PermissionRegistry,
  definePermission,
} from '../../kernel/registry/permission.registry.js';
import { AuthController } from './api/auth.controller.js';
import { SESSION_PORT } from './contracts/index.js';
import { AuthService } from './application/auth.service.js';
import { PasswordResetService } from './application/password-reset.service.js';
import { SessionService } from './application/session.service.js';

const MODULE = 'identity';

/**
 * identity — users, sessions, MFA.
 *
 * Owned tables: platform.users, platform.sessions, platform.mfa_backup_codes,
 * platform.otp_challenges.
 *
 * These are the only tables not under row-level security, because they are read
 * before a tenant scope exists — during login, which is exactly when there is no
 * company to filter by. Access to them is confined to this module, and TR-3.1.2
 * is what enforces that.
 */
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        secret: config.crypto.jwtSecret,
        signOptions: { expiresIn: config.crypto.accessTtl, issuer: 'vahi' },
        verifyOptions: { issuer: 'vahi' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    PasswordResetService,
    { provide: SESSION_PORT, useExisting: SessionService },
  ],
  exports: [SESSION_PORT, JwtModule],
})
export class IdentityModule implements OnModuleInit {
  constructor(private readonly permissions: PermissionRegistry) {}

  onModuleInit(): void {
    for (const permission of [
      definePermission(MODULE, 'user', 'read', 'View team members', 'See who has access'),
      definePermission(MODULE, 'user', 'manage', 'Manage team members', 'Invite, suspend and remove people', {
        scope: 'org',
      }),
      definePermission(MODULE, 'role', 'read', 'View roles', 'See role definitions', { scope: 'org' }),
      definePermission(MODULE, 'role', 'manage', 'Manage roles', 'Create roles and change permissions', {
        scope: 'org',
      }),
    ]) {
      this.permissions.register(permission);
    }
  }
}
