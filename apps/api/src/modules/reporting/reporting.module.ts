import { Module, type OnModuleInit } from '@nestjs/common';
import {
  PermissionRegistry,
  definePermission,
} from '../../kernel/registry/permission.registry.js';
import { ReportRegistry } from '../../kernel/registry/report.registry.js';
import { ReportController } from './api/report.controller.js';
import { trialBalanceReport } from './domain/trial-balance.report.js';

const MODULE = 'reporting';

/**
 * reporting — read models and exports.
 *
 * Owned tables: none. It reads across the ledger and the masters, which is
 * exactly why Architecture §5 rule 4 forbids any write-side module from
 * depending on it: reports may lag, and a posting path that waited on one would
 * inherit that lag.
 *
 * Reports arrive through the registry, so adding one is a file and a line.
 */
@Module({
  controllers: [ReportController],
})
export class ReportingModule implements OnModuleInit {
  constructor(
    private readonly permissions: PermissionRegistry,
    private readonly reports: ReportRegistry,
  ) {}

  onModuleInit(): void {
    for (const permission of [
      definePermission(MODULE, 'report', 'read', 'View reports', 'Open financial and statutory reports'),
      definePermission(MODULE, 'report', 'export', 'Export reports', 'Download report data as CSV or Excel'),
    ]) {
      this.permissions.register(permission);
    }

    this.reports.register(trialBalanceReport);
  }
}
