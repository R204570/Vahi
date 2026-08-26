import { Module, type OnModuleInit } from '@nestjs/common';
import {
  PermissionRegistry,
  definePermission,
} from '../../kernel/registry/permission.registry.js';
import { IdentityModule } from '../identity/identity.module.js';
import { CompanyController } from './api/company.controller.js';

const MODULE = 'tenancy';

/**
 * tenancy — organizations, companies, GSTINs, branches, financial years.
 *
 * Owned tables: platform.organizations, platform.companies,
 * platform.gst_registrations, platform.branches, platform.financial_years.
 *
 * Emits: tenancy.CompanyProvisioned.
 * Depends on: nothing. This is a platform module, so it stays ignorant of
 * invoices, tax and the ledger (Architecture §5 rule 1). Provisioning a company
 * *and* its chart of accounts is composed in src/app/provisioning, above both,
 * rather than reaching across from here.
 */
@Module({
  // Switching company re-scopes a session, which is identity's to do — so we
  // take its port rather than touching the session table (TR-3.1.2).
  imports: [IdentityModule],
  controllers: [CompanyController],
  providers: [],
  exports: [],
})
export class TenancyModule implements OnModuleInit {
  constructor(private readonly permissions: PermissionRegistry) {}

  onModuleInit(): void {
    for (const permission of [
      definePermission(MODULE, 'company', 'read', 'View company', 'See company details and switch between companies'),
      definePermission(MODULE, 'company', 'create', 'Add companies', 'Create a new set of books', {
        scope: 'org',
      }),
      definePermission(MODULE, 'company', 'update', 'Edit company', 'Change company details, GSTINs and branding'),
      definePermission(MODULE, 'company', 'manage', 'Manage companies', 'Full control over company setup', {
        scope: 'org',
      }),
    ]) {
      this.permissions.register(permission);
    }
  }
}
