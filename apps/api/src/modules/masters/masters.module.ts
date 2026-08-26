import { Module, type OnModuleInit } from '@nestjs/common';
import {
  PermissionRegistry,
  definePermission,
} from '../../kernel/registry/permission.registry.js';
import { AccountController, HsnController, ItemController } from './api/item.controller.js';
import { PartyController } from './api/party.controller.js';

const MODULE = 'masters';

/**
 * masters — parties, items, HSN, the chart of accounts.
 *
 * Owned tables: masters.parties, masters.ledger_accounts,
 * masters.account_groups, masters.items, masters.hsn_codes,
 * masters.hsn_tax_rates, masters.uqc_codes.
 */
@Module({
  controllers: [PartyController, ItemController, HsnController, AccountController],
})
export class MastersModule implements OnModuleInit {
  constructor(private readonly permissions: PermissionRegistry) {}

  onModuleInit(): void {
    for (const permission of [
      definePermission(MODULE, 'party', 'read', 'View parties', 'See customers and suppliers'),
      definePermission(MODULE, 'party', 'create', 'Add parties', 'Create customers and suppliers', {
        impliedBy: ['party:manage'],
      }),
      definePermission(MODULE, 'party', 'update', 'Edit parties', 'Change party details', {
        impliedBy: ['party:manage'],
      }),
      definePermission(MODULE, 'party', 'manage', 'Manage parties', 'Full control over the party master'),
      definePermission(MODULE, 'item', 'read', 'View items', 'See the item master'),
      definePermission(MODULE, 'item', 'create', 'Add items', 'Create items and services', {
        impliedBy: ['item:manage'],
      }),
      definePermission(MODULE, 'item', 'manage', 'Manage items', 'Full control over the item master'),
      definePermission(MODULE, 'account', 'read', 'View chart of accounts', 'See ledger accounts and groups'),
      definePermission(MODULE, 'account', 'manage', 'Manage chart of accounts', 'Add and re-group ledger accounts'),
    ]) {
      this.permissions.register(permission);
    }
  }
}
