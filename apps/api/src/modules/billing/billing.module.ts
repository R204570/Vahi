import { Module, type OnModuleInit } from '@nestjs/common';
import { PermissionRegistry, definePermission } from '../../kernel/registry/permission.registry.js';
import { VoucherTypeRegistry } from '../../kernel/registry/voucher-type.registry.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { InvoiceController } from './api/invoice.controller.js';
import {
  billOfSupplyType,
  creditNoteType,
  salesInvoiceType,
} from './domain/sales-invoice.type.js';

const MODULE = 'billing';

/**
 * billing — sales vouchers.
 *
 * Owned tables: none of its own yet; it writes through the ledger port, which
 * is the point. A sales invoice is not a separate table with its own rules, it
 * is a voucher type.
 *
 * This whole module's contribution to the posting engine is the three
 * registrations below. Removing the import removes the document types, their
 * permissions and their routes, and nothing else notices (TR-3.1.5).
 */
@Module({
  imports: [LedgerModule],
  controllers: [InvoiceController],
})
export class BillingModule implements OnModuleInit {
  constructor(
    private readonly voucherTypes: VoucherTypeRegistry,
    private readonly permissions: PermissionRegistry,
  ) {}

  onModuleInit(): void {
    this.voucherTypes.register(salesInvoiceType);
    this.voucherTypes.register(creditNoteType);
    this.voucherTypes.register(billOfSupplyType);

    for (const permission of [
      definePermission(MODULE, 'invoice', 'read', 'View invoices', 'See sales invoices and their totals'),
      definePermission(MODULE, 'invoice', 'create', 'Draft invoices', 'Create and edit invoice drafts', {
        impliedBy: ['invoice:manage'],
      }),
      definePermission(MODULE, 'invoice', 'post', 'Post invoices', 'Finalise an invoice and write it to the ledger', {
        impliedBy: ['invoice:manage'],
      }),
      definePermission(MODULE, 'invoice', 'amend', 'Amend invoices', 'Supersede a posted invoice with a corrected one', {
        impliedBy: ['invoice:manage'],
      }),
      definePermission(MODULE, 'invoice', 'void', 'Cancel invoices', 'Cancel an invoice that was never issued', {
        impliedBy: ['invoice:manage'],
      }),
      definePermission(MODULE, 'invoice', 'approve', 'Approve invoices', 'Approve invoices above the maker–checker threshold'),
      definePermission(MODULE, 'invoice', 'export', 'Export invoices', 'Download invoice data'),
      definePermission(MODULE, 'invoice', 'manage', 'Manage billing', 'Full control over sales documents'),
    ]) {
      this.permissions.register(permission);
    }
  }
}
