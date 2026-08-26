import { Module, type OnModuleInit } from '@nestjs/common';
import { PermissionRegistry, definePermission } from '../../kernel/registry/permission.registry.js';
import { VoucherTypeRegistry } from '../../kernel/registry/voucher-type.registry.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { PaymentController } from './api/payment.controller.js';
import { AllocationService } from './application/allocation.service.js';
import { contraType, paymentType, receiptType } from './domain/receipt.type.js';

const MODULE = 'payments';

/**
 * payments — receipts, payments, contras, and what they settle.
 *
 * Owned tables: ledger.allocations.
 *
 * The module that makes the rest mean something: until a receipt clears an
 * invoice, every invoice ever raised is outstanding and the cash position is
 * fiction.
 */
@Module({
  imports: [LedgerModule],
  controllers: [PaymentController],
  providers: [AllocationService],
  exports: [AllocationService],
})
export class PaymentsModule implements OnModuleInit {
  constructor(
    private readonly voucherTypes: VoucherTypeRegistry,
    private readonly permissions: PermissionRegistry,
  ) {}

  onModuleInit(): void {
    this.voucherTypes.register(receiptType);
    this.voucherTypes.register(paymentType);
    this.voucherTypes.register(contraType);

    for (const permission of [
      definePermission(MODULE, 'payment', 'read', 'View receipts', 'See money received and paid'),
      definePermission(MODULE, 'payment', 'create', 'Record receipts', 'Enter receipts and payments', {
        impliedBy: ['payment:manage'],
      }),
      definePermission(MODULE, 'payment', 'post', 'Post receipts', 'Finalise a receipt and apply it to invoices', {
        impliedBy: ['payment:manage'],
      }),
      definePermission(MODULE, 'payment', 'manage', 'Manage receipts', 'Full control over money movement'),
    ]) {
      this.permissions.register(permission);
    }
  }
}
