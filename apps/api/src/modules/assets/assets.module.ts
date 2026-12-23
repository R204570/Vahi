import { Module, type OnModuleInit } from '@nestjs/common';
import { PermissionRegistry, definePermission } from '../../kernel/registry/permission.registry.js';
import { ReportRegistry } from '../../kernel/registry/report.registry.js';
import { VoucherTypeRegistry } from '../../kernel/registry/voucher-type.registry.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { AssetController } from './api/asset.controller.js';
import { AssetService } from './application/asset.service.js';
import { DepreciationService } from './application/depreciation.service.js';
import { fixedAssetsReport, taxDepreciationReport } from './application/reports.js';
import { depreciationType } from './domain/depreciation.type.js';

const MODULE = 'assets';

/**
 * assets — what the business owns and uses, and what each year of use costs.
 *
 * Owned tables: ledger.assets, ledger.depreciation_runs, ledger.depreciation_lines.
 *
 * Two depreciations, side by side and never mixed: the Companies Act figure,
 * which posts to the books, and the income-tax figure, which is worked out from
 * the same register and posts nowhere (PRD F13).
 */
@Module({
  imports: [LedgerModule],
  controllers: [AssetController],
  providers: [AssetService, DepreciationService],
})
export class AssetsModule implements OnModuleInit {
  constructor(
    private readonly voucherTypes: VoucherTypeRegistry,
    private readonly permissions: PermissionRegistry,
    private readonly reports: ReportRegistry,
  ) {}

  onModuleInit(): void {
    this.voucherTypes.register(depreciationType);
    this.reports.register(fixedAssetsReport);
    this.reports.register(taxDepreciationReport);

    for (const permission of [
      definePermission(MODULE, 'asset', 'read', 'View fixed assets', 'See the register and its depreciation'),
      definePermission(MODULE, 'asset', 'create', 'Add fixed assets', 'Record what the business bought or already owned', {
        impliedBy: ['asset:manage'],
      }),
      definePermission(MODULE, 'asset', 'post', 'Charge depreciation', 'Post depreciation, and sell or scrap an asset', {
        impliedBy: ['asset:manage'],
      }),
      definePermission(MODULE, 'asset', 'approve', 'Accept tax claims', 'Accept additional depreciation for income tax', {
        impliedBy: ['asset:manage'],
      }),
      definePermission(MODULE, 'asset', 'manage', 'Manage fixed assets', 'Full control over the register'),
    ]) {
      this.permissions.register(permission);
    }
  }
}
