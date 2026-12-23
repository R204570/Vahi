import { Module, type OnModuleInit } from '@nestjs/common';
import { PermissionRegistry, definePermission } from '../../kernel/registry/permission.registry.js';
import { ReturnsController } from './api/returns.controller.js';
import { ReturnsService } from './application/returns.service.js';

const MODULE = 'returns';

/**
 * returns — GSTR-1 and GSTR-3B, prepared from the books (PRD F11).
 *
 * Owns no tables. It reads posted documents and works the forms out each time,
 * so a return can never be out of step with the ledger, and it closes a period
 * once the return is filed. Filing itself happens on the GST portal.
 */
@Module({
  controllers: [ReturnsController],
  providers: [ReturnsService],
})
export class ReturnsModule implements OnModuleInit {
  constructor(private readonly permissions: PermissionRegistry) {}

  onModuleInit(): void {
    for (const permission of [
      definePermission(MODULE, 'return', 'read', 'View GST returns', 'See and download prepared GSTR-1 and GSTR-3B'),
      definePermission(MODULE, 'return', 'file', 'Close a filed period', 'Stop entries being dated in a period once its return is filed'),
      definePermission(MODULE, 'return', 'unlock', 'Reopen a closed period', 'Allow entries in a period whose return was filed'),
    ]) {
      this.permissions.register(permission);
    }
  }
}
