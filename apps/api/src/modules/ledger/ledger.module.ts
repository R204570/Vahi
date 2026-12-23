import { Module, type OnModuleInit } from '@nestjs/common';
import { VoucherTypeRegistry } from '../../kernel/registry/voucher-type.registry.js';
import { PostingEngine } from './application/posting-engine.service.js';
import { LEDGER_PORT } from './contracts/ledger.port.js';
import { journalType, openingBalanceType } from './domain/direct.types.js';
import { ChartOfAccountsResolver } from './infrastructure/chart-of-accounts.resolver.js';
import { NumberAllocator } from './infrastructure/number-allocator.js';

/**
 * ledger — accounts, journals, periods, the posting engine.
 *
 * Owned tables: ledger.vouchers, ledger.voucher_lines, ledger.line_taxes,
 * ledger.journal_lines, ledger.period_locks, ledger.numbering_series,
 * ledger.number_allocations.
 *
 * Exports only the port. Everything accounting-related depends on this module;
 * it depends on nothing but the kernel.
 */
@Module({
  providers: [
    ChartOfAccountsResolver,
    NumberAllocator,
    PostingEngine,
    { provide: LEDGER_PORT, useExisting: PostingEngine },
  ],
  exports: [LEDGER_PORT, PostingEngine, ChartOfAccountsResolver],
})
export class LedgerModule implements OnModuleInit {
  constructor(private readonly voucherTypes: VoucherTypeRegistry) {}

  onModuleInit(): void {
    this.voucherTypes.register(journalType);
    this.voucherTypes.register(openingBalanceType);
  }
}
