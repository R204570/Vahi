import { Global, Module } from '@nestjs/common';
import { AUDIT_PORT } from '../../kernel/ports/audit.port.js';
import { AuditService } from './application/audit.service.js';

/**
 * audit — the hash-chained, append-only record of what happened.
 *
 * Owned tables: platform.audit_log.
 *
 * Global because every mutating request passes through the interceptor that
 * depends on it. It supplies the kernel's AuditPort, so the dependency points
 * module → kernel and never the reverse.
 *
 * Note what this module cannot do: UPDATE and DELETE on platform.audit_log are
 * revoked from the application role, so even a bug here cannot rewrite history.
 */
@Global()
@Module({
  providers: [AuditService, { provide: AUDIT_PORT, useExisting: AuditService }],
  exports: [AUDIT_PORT],
})
export class AuditModule {}
