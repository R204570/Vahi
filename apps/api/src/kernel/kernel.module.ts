import { Global, Module } from '@nestjs/common';
import { FilesystemStorageAdapter } from './adapters/filesystem-storage.adapter.js';
import { ConsoleMailerAdapter } from './adapters/console-mailer.adapter.js';
import { MemoryCacheAdapter } from './adapters/memory-cache.adapter.js';
import { PostgresQueueAdapter } from './adapters/postgres-queue.adapter.js';
import { APP_CONFIG, loadConfig, type AppConfig } from './config/env.js';
import { KeyVault } from './crypto/key-vault.service.js';
import { ProtectedFields } from './crypto/protected-fields.service.js';
import { KEY_PROVIDER } from './crypto/key-provider.port.js';
import { LocalKeyProvider } from './crypto/local-key-provider.js';
import { PasswordService } from './crypto/password.service.js';
import { PrismaService } from './db/prisma.service.js';
import { TenantDb } from './db/tenant-db.service.js';
import { OutboxRelay } from './outbox/outbox-relay.service.js';
import { OutboxService } from './outbox/outbox.service.js';
import { CACHE_PORT } from './ports/cache.port.js';
import { QUEUE_PORT } from './ports/queue.port.js';
import { MAILER_PORT } from './ports/mailer.port.js';
import { STORAGE_PORT } from './ports/storage.port.js';
import { PermissionRegistry } from './registry/permission.registry.js';
import { ReportRegistry } from './registry/report.registry.js';
import { VoucherTypeRegistry } from './registry/voucher-type.registry.js';

/**
 * The kernel: infrastructure, ports and registries. It knows nothing about
 * invoices, GST or parties, and dependency-cruiser fails the build if it ever
 * imports a module — the dependency only ever points the other way.
 *
 * Adapter selection happens here, once. Everything above depends on the port,
 * so switching Redis on later is a change to this file alone (MOD-7).
 */
@Global()
@Module({
  providers: [
    { provide: APP_CONFIG, useFactory: (): AppConfig => loadConfig() },

    PrismaService,
    TenantDb,

    PasswordService,
    KeyVault,
    ProtectedFields,
    { provide: KEY_PROVIDER, useClass: LocalKeyProvider },

    { provide: QUEUE_PORT, useClass: PostgresQueueAdapter },
    { provide: CACHE_PORT, useClass: MemoryCacheAdapter },
    { provide: STORAGE_PORT, useClass: FilesystemStorageAdapter },
    { provide: MAILER_PORT, useClass: ConsoleMailerAdapter },

    OutboxService,
    OutboxRelay,

    VoucherTypeRegistry,
    PermissionRegistry,
    ReportRegistry,
  ],
  exports: [
    APP_CONFIG,
    PrismaService,
    TenantDb,
    PasswordService,
    KeyVault,
    ProtectedFields,
    KEY_PROVIDER,
    QUEUE_PORT,
    CACHE_PORT,
    STORAGE_PORT,
    MAILER_PORT,
    OutboxService,
    OutboxRelay,
    VoucherTypeRegistry,
    PermissionRegistry,
    ReportRegistry,
  ],
})
export class KernelModule {}
