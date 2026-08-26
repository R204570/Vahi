import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../kernel/db/prisma.service.js';
import { Public } from '../kernel/http/auth.guard.js';
import { PermissionRegistry } from '../kernel/registry/permission.registry.js';
import { ReportRegistry } from '../kernel/registry/report.registry.js';
import { VoucherTypeRegistry } from '../kernel/registry/voucher-type.registry.js';

@Controller('api/v1')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionRegistry,
    private readonly voucherTypes: VoucherTypeRegistry,
    private readonly reports: ReportRegistry,
  ) {}

  @Public()
  @Get('health')
  async health() {
    // A health check that does not touch the database is a health check that
    // reports green while every request fails.
    const [row] = await this.prisma.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`;

    return {
      status: row?.ok === 1 ? 'ok' : 'degraded',
      time: new Date().toISOString(),
      registries: {
        permissions: this.permissions.size,
        voucherTypes: this.voucherTypes.size,
        reports: this.reports.size,
      },
    };
  }

  /** What this deployment can do — used by role editors and the app shell. */
  @Public()
  @Get('capabilities')
  capabilities() {
    return {
      voucherTypes: this.voucherTypes.all().map((t) => ({
        id: t.id,
        label: t.label,
        module: t.module,
        requiresParty: t.requiresParty,
        gstBearing: t.gstBearing,
      })),
      reports: this.reports.all().map((r) => ({
        id: r.id,
        title: r.title,
        group: r.group,
        module: r.module,
      })),
      permissions: this.permissions.all().map((p) => ({
        id: p.id,
        module: p.module,
        label: p.label,
        description: p.description,
        mutating: p.mutating,
      })),
    };
  }
}
