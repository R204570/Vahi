import { Global, Module } from '@nestjs/common';
import { AUTHZ_PORT } from '../../kernel/ports/authz.port.js';
import { PolicyService } from './application/policy.service.js';

/**
 * authorization — roles, the permission catalogue, the policy engine.
 *
 * Owned tables: platform.roles, platform.role_permissions,
 * platform.role_assignments, platform.practice_authorizations.
 *
 * Global because every request passes through the guard that depends on it.
 * It supplies the kernel's AuthzPort, so the dependency points module → kernel
 * and never the reverse.
 */
@Global()
@Module({
  providers: [PolicyService, { provide: AUTHZ_PORT, useExisting: PolicyService }],
  exports: [AUTHZ_PORT, PolicyService],
})
export class AuthorizationModule {}
