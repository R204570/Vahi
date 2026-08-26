import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '../../../generated/prisma/index.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';

/**
 * The runtime database client.
 *
 * It connects as `vahi_app`, which is neither the schema owner nor a superuser
 * and carries NOBYPASSRLS. That is deliberate: it means row-level security is
 * not something the application opts into, it is something the application
 * cannot escape. Migrations run separately, as the owner.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({
      datasourceUrl: config.db.appUrl,
      log: config.isProduction
        ? [{ emit: 'event', level: 'warn' }, { emit: 'event', level: 'error' }]
        : [{ emit: 'event', level: 'warn' }, { emit: 'event', level: 'error' }],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    await this.assertNotPrivileged();
    this.logger.log('Database connected as the unprivileged application role');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * SEC-4.1 is a claim about the connection, so we verify it on every boot
   * rather than trusting the connection string. A deployment that accidentally
   * points the app at the owner role fails loudly here instead of silently
   * serving every tenant's data through a broken policy.
   */
  private async assertNotPrivileged(): Promise<void> {
    const [row] = await this.$queryRaw<
      { rolname: string; rolsuper: boolean; rolbypassrls: boolean }[]
    >`SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;

    if (!row) throw new Error('Could not resolve the current database role');

    if (row.rolsuper || row.rolbypassrls) {
      throw new Error(
        `SEC-4.1 violation: the application is connected as "${row.rolname}", which can bypass ` +
          `row-level security. Point APP_DATABASE_URL at a NOSUPERUSER, NOBYPASSRLS role.`,
      );
    }
  }
}
