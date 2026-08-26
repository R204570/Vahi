import { Injectable } from '@nestjs/common';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';

export interface AllocateInput {
  readonly companyId: string;
  readonly branchId: string | null;
  readonly kind: string;
  readonly financialYearId: string;
  readonly defaults: {
    readonly defaultPrefix: string;
    readonly padding: number;
    readonly resetPolicy: 'fy' | 'never' | 'monthly';
  };
}

/**
 * Gapless document numbering (TR-4.1.5).
 *
 * The allocation is a call into `ledger.allocate_number`, which takes a row lock
 * on the series inside the current transaction. Two concurrent posts serialise
 * on that lock; a post that fails afterwards rolls the increment back with
 * everything else.
 *
 * A PostgreSQL SEQUENCE would be faster and wrong: sequences do not roll back,
 * so a failed save leaves a hole in the invoice run, and Rule 46 requires the
 * run to be consecutive. The hole is not a cosmetic problem — it is the thing
 * an officer asks about first.
 */
@Injectable()
export class NumberAllocator {
  async allocate(
    tx: TenantClient,
    input: AllocateInput,
  ): Promise<{ number: string; seriesId: string }> {
    const series = await this.ensureSeries(tx, input);

    const [row] = await tx.$queryRaw<Array<{ allocate_number: string }>>`
      SELECT ledger.allocate_number(${series}::uuid)`;

    const number = row?.allocate_number;
    if (!number) throw new Error(`Number allocation returned nothing for series ${series}`);

    return { number, seriesId: series };
  }

  /** Records which voucher took the number, so gap detection can explain itself. */
  async linkAllocation(
    tx: TenantClient,
    seriesId: string,
    number: string,
    voucherId: string,
  ): Promise<void> {
    await tx.numberAllocation.updateMany({
      where: { seriesId, number },
      data: { voucherId },
    });
  }

  /**
   * A company that has just started billing has no series yet. Creating one on
   * first use beats making onboarding ask "what should your credit note prefix
   * be?" before the user has raised a single invoice.
   */
  private async ensureSeries(tx: TenantClient, input: AllocateInput): Promise<string> {
    const existing = await tx.numberingSeries.findFirst({
      where: {
        companyId: input.companyId,
        branchId: input.branchId,
        kind: input.kind as never,
        financialYearId: input.financialYearId,
      },
      select: { id: true },
    });
    if (existing) return existing.id;

    const fy = await tx.financialYear.findUniqueOrThrow({
      where: { id: input.financialYearId },
      select: { label: true, startsOn: true },
    });

    // 'FY 2025-26' → '25-26', the form Indian invoice numbers actually use.
    const short = fy.label.replace(/^FY\s*/i, '').replace(/^\d{2}/, '');

    const created = await tx.numberingSeries.create({
      data: {
        companyId: input.companyId,
        branchId: input.branchId,
        kind: input.kind as never,
        financialYearId: input.financialYearId,
        prefix: `${input.defaults.defaultPrefix}${short}/`,
        padding: input.defaults.padding,
        resetPolicy: input.defaults.resetPolicy,
        nextNumber: 1,
      },
      select: { id: true },
    });
    return created.id;
  }
}
