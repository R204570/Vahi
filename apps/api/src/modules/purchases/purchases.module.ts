import { Module, type OnModuleInit } from '@nestjs/common';
import { PermissionRegistry, definePermission } from '../../kernel/registry/permission.registry.js';
import { VoucherTypeRegistry } from '../../kernel/registry/voucher-type.registry.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { PurchaseController } from './api/purchase.controller.js';
import {
  debitNoteType,
  purchaseBillType,
  purchaseReturnType,
} from './domain/purchase-bill.type.js';

const MODULE = 'purchases';

/**
 * purchases — supplier bills and the input tax credit they carry.
 *
 * Owned tables: none of its own. Like billing, it contributes voucher types and
 * writes through the ledger port. A purchase bill is not a separate table with
 * separate rules; it is a voucher whose tax happens to be an asset.
 */
@Module({
  imports: [LedgerModule],
  controllers: [PurchaseController],
})
export class PurchasesModule implements OnModuleInit {
  constructor(
    private readonly voucherTypes: VoucherTypeRegistry,
    private readonly permissions: PermissionRegistry,
  ) {}

  onModuleInit(): void {
    this.voucherTypes.register(purchaseBillType);
    this.voucherTypes.register(purchaseReturnType);
    this.voucherTypes.register(debitNoteType);

    for (const permission of [
      definePermission(MODULE, 'purchase', 'read', 'View purchases', 'See supplier bills and input credit'),
      definePermission(MODULE, 'purchase', 'create', 'Draft bills', 'Record supplier bills', {
        impliedBy: ['purchase:manage'],
      }),
      definePermission(MODULE, 'purchase', 'post', 'Post bills', 'Finalise a bill and claim its input credit', {
        impliedBy: ['purchase:manage'],
      }),
      definePermission(MODULE, 'purchase', 'amend', 'Amend bills', 'Supersede a posted bill', {
        impliedBy: ['purchase:manage'],
      }),
      definePermission(MODULE, 'purchase', 'export', 'Export purchases', 'Download purchase data'),
      definePermission(MODULE, 'purchase', 'manage', 'Manage purchases', 'Full control over inward documents'),
    ]) {
      this.permissions.register(permission);
    }
  }
}
