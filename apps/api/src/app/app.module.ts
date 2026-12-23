import { MiddlewareConsumer, Module, type NestModule, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Inject } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../kernel/config/env.js';
import { AuditInterceptor } from '../kernel/http/audit.interceptor.js';
import { AuthGuard } from '../kernel/http/auth.guard.js';
import { CsrfGuard } from '../kernel/http/csrf.guard.js';
import { IdempotencyInterceptor } from '../kernel/http/idempotency.interceptor.js';
import { RateLimitGuard } from '../kernel/http/rate-limit.guard.js';
import { RequestContextMiddleware } from '../kernel/http/request-context.js';
import { KernelModule } from '../kernel/kernel.module.js';
import { PermissionRegistry } from '../kernel/registry/permission.registry.js';
import { ReportRegistry } from '../kernel/registry/report.registry.js';
import { VoucherTypeRegistry } from '../kernel/registry/voucher-type.registry.js';
import { AssetsModule } from '../modules/assets/assets.module.js';
import { ReturnsModule } from '../modules/returns/returns.module.js';
import { AuditModule } from '../modules/audit/audit.module.js';
import { AuthorizationModule } from '../modules/authorization/authorization.module.js';
import { BillingModule } from '../modules/billing/billing.module.js';
import { IdentityModule } from '../modules/identity/identity.module.js';
import { LedgerModule } from '../modules/ledger/ledger.module.js';
import { MastersModule } from '../modules/masters/masters.module.js';
import { PaymentsModule } from '../modules/payments/payments.module.js';
import { PurchasesModule } from '../modules/purchases/purchases.module.js';
import { ReportingModule } from '../modules/reporting/reporting.module.js';
import { TaxEngineModule } from '../modules/tax-engine/tax-engine.module.js';
import { TenancyModule } from '../modules/tenancy/tenancy.module.js';
import { HealthController } from './health.controller.js';
import { CompanyProvisioner } from './provisioning/company-provisioner.service.js';
import { OnboardingController } from './provisioning/onboarding.controller.js';

/**
 * The composition root.
 *
 * TR-3.3.3 in spirit: this is the only place features are wired. Removing a
 * module from the list below removes it entirely — its routes stop existing,
 * its permissions vanish from role editors, and its voucher types are no longer
 * registered. `DISABLED_MODULES` does the same thing at runtime (TR-3.1.5).
 */
const FEATURE_MODULES = [
  // Platform
  AuditModule,
  IdentityModule,
  AuthorizationModule,
  TenancyModule,
  // Core accounting
  TaxEngineModule,
  LedgerModule,
  MastersModule,
  // Transactional
  BillingModule,
  PurchasesModule,
  PaymentsModule,
  AssetsModule,
  ReturnsModule,
  // Read side
  ReportingModule,
];

@Module({
  imports: [KernelModule, ...FEATURE_MODULES],
  controllers: [HealthController, OnboardingController],
  providers: [
    CompanyProvisioner,
    /**
     * Guards run in registration order, and the order is deliberate:
     *
     *   1. rate limit — refuse a flood before spending a database round trip
     *      on resolving who is behind it
     *   2. CSRF      — cheap, and it must not depend on authentication having
     *      succeeded
     *   3. auth      — the expensive one: token verification, principal
     *      resolution, permission check
     */
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    // Applied to every route. `@Public()` is the explicit opt-out, so an
    // endpoint nobody classified is closed rather than open (TR-5.10).
    { provide: APP_GUARD, useClass: AuthGuard },

    /**
     * Interceptors are the other way round: idempotency has to wrap the audit
     * writer, so that a replayed request returns the stored response without
     * recording a second audit entry for work that did not happen again.
     */
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    // SEC-7.1 — every mutating request writes a record. Doing it here rather
    // than in each use case is the difference between a complete trail and one
    // that covers whatever the author remembered.
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule implements NestModule, OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly permissions: PermissionRegistry,
    private readonly voucherTypes: VoucherTypeRegistry,
    private readonly reports: ReportRegistry,
  ) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }

  onApplicationBootstrap(): void {
    // TR-3.1.5 — a disabled module's contributions are withdrawn, and nothing
    // else fails. The registries are the reason that is possible at all.
    for (const module of this.config.disabledModules) {
      this.permissions.removeModule(module);
      this.voucherTypes.removeModule(module);
      this.reports.removeModule(module);
    }

    // Registration is a boot-time activity. Freezing makes a late registration
    // a loud error rather than behaviour that depends on request ordering.
    this.permissions.freeze();
    this.voucherTypes.freeze();
    this.reports.freeze();
  }
}
