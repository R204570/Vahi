import { Injectable, Logger } from '@nestjs/common';
import { Money } from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import { ConflictError, ValidationError } from '../../../kernel/errors/domain-error.js';

export interface OutstandingDocument {
  readonly id: string;
  readonly number: string | null;
  readonly kind: string;
  readonly voucherDate: string;
  readonly dueDate: string | null;
  readonly grandTotal: string;
  readonly allocated: string;
  readonly outstanding: string;
  /** Days past due. Negative means not yet due. */
  readonly overdueDays: number;
}

export type SettlementKind = 'receipt' | 'payment';

/**
 * What each kind of money may clear.
 *
 * One party can be both a customer and a supplier, and then "outstanding" has
 * two sides that must not be mixed: applying a payment to an invoice they owe
 * *us* would mark it settled by money that went the wrong way.
 *
 * A debit note sits with receipts: it is raised on a supplier and reduces what
 * we owe them, so what settles it is a refund coming in.
 */
const SETTLES: Readonly<Record<SettlementKind, readonly string[]>> = {
  receipt: ['sales_invoice', 'export_invoice', 'bill_of_supply', 'debit_note'],
  payment: ['purchase_bill'],
};

const isSettlementKind = (kind: string): kind is SettlementKind => Object.hasOwn(SETTLES, kind);

/**
 * Applying money to documents.
 *
 * Kept apart from posting on purpose. A receipt's journal is complete the
 * moment it is posted — bank debited, customer credited — regardless of which
 * invoices it is later applied to. Allocation only records *which*, so it can
 * be undone and redone without a single journal correction.
 *
 * If allocation were a posting, moving a receipt from the wrong invoice to the
 * right one would mean a reversal and a re-post, and a busy month would end
 * with more correction entries than real ones.
 */
@Injectable()
export class AllocationService {
  private readonly logger = new Logger(AllocationService.name);

  /**
   * What a party still owes, oldest first.
   *
   * Oldest first because that is how money is actually applied — and because
   * an ageing report that let a user pay June before April would produce a
   * bucket profile that does not match the cash.
   *
   * Pass `settledBy` to see only the side that kind of money can clear.
   */
  async outstandingFor(
    tx: TenantClient,
    companyId: string,
    partyId: string,
    asOf: string = new Date().toISOString().slice(0, 10),
    settledBy?: SettlementKind,
  ): Promise<OutstandingDocument[]> {
    const kinds = settledBy ? SETTLES[settledBy] : Object.values(SETTLES).flat();

    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        number: string | null;
        kind: string;
        voucher_date: Date;
        due_date: Date | null;
        grand_total: string;
        allocated: string;
      }>
    >`
      SELECT v.id,
             v.number,
             v.kind::TEXT                      AS kind,
             v.voucher_date,
             v.due_date,
             v.grand_total::TEXT               AS grand_total,
             COALESCE(SUM(a.amount), 0)::TEXT  AS allocated
        FROM ledger.vouchers v
        LEFT JOIN ledger.allocations a ON a.settled_id = v.id
       WHERE v.company_id = ${companyId}::uuid
         AND v.party_id   = ${partyId}::uuid
         AND v.status     = 'posted'
         AND v.voucher_date <= ${new Date(asOf)}
         -- Only documents that create a balance. A receipt is what settles
         -- these, not something to be settled itself.
         AND v.kind::TEXT = ANY(${kinds})
       GROUP BY v.id, v.number, v.kind, v.voucher_date, v.due_date, v.grand_total
      HAVING v.grand_total > COALESCE(SUM(a.amount), 0)
       ORDER BY v.voucher_date, v.id`;

    const today = new Date(asOf);

    return rows.map((row) => {
      const total = Money.of(row.grand_total);
      const allocated = Money.of(row.allocated);
      const due = row.due_date ?? row.voucher_date;

      return {
        id: row.id,
        number: row.number,
        kind: row.kind,
        voucherDate: row.voucher_date.toISOString().slice(0, 10),
        dueDate: row.due_date?.toISOString().slice(0, 10) ?? null,
        grandTotal: total.toString(),
        allocated: allocated.toString(),
        outstanding: total.minus(allocated).toString(),
        overdueDays: Math.floor((today.getTime() - due.getTime()) / 86_400_000),
      };
    });
  }

  /**
   * Applies a settlement across documents.
   *
   * The database refuses over-allocation on either side, so this cannot create
   * a negative receivable even if the arithmetic here were wrong. What it adds
   * is a message the user can act on instead of a constraint violation.
   */
  async allocate(
    tx: TenantClient,
    input: {
      companyId: string;
      settlementId: string;
      settlementDate: string;
      actorId: string;
      lines: ReadonlyArray<{ voucherId: string; amount: string }>;
    },
  ): Promise<{ allocated: string; unapplied: string }> {
    const settlement = await tx.voucher.findFirst({
      where: { id: input.settlementId },
      select: {
        id: true,
        number: true,
        kind: true,
        partyId: true,
        grandTotal: true,
        status: true,
        voucherDate: true,
      },
    });
    if (!settlement) throw new ValidationError('That receipt could not be found.');
    if (settlement.status !== 'posted') {
      throw new ConflictError('Only a posted receipt can be applied to invoices.');
    }
    if (!isSettlementKind(settlement.kind)) {
      throw new ValidationError('Only a receipt or a payment can be applied to documents.');
    }
    const settles = SETTLES[settlement.kind];

    const total = Money.of(settlement.grandTotal.toString());
    const requested = Money.sum(input.lines.map((l) => Money.of(l.amount)));

    if (requested.greaterThan(total)) {
      throw new ValidationError(
        `You are applying ${requested.toString()} of a ${settlement.kind} worth ${total.toString()}. ` +
          `Reduce the amounts, or record the difference as a separate ${settlement.kind}.`,
      );
    }

    for (const line of input.lines) {
      const amount = Money.of(line.amount);
      if (amount.isZero()) continue;
      if (amount.isNegative()) {
        throw new ValidationError('An allocation cannot be negative.');
      }

      const settled = await tx.voucher.findFirst({
        where: { id: line.voucherId },
        select: {
          id: true,
          number: true,
          kind: true,
          partyId: true,
          voucherDate: true,
          grandTotal: true,
        },
      });
      if (!settled) throw new ValidationError('One of those documents could not be found.');

      if (!settles.includes(settled.kind)) {
        throw new ValidationError(
          settlement.kind === 'payment'
            ? `${settled.number ?? 'That document'} is not a supplier bill, so a payment cannot clear it.`
            : `${settled.number ?? 'That document'} is money you owe, so a receipt cannot clear it.`,
        );
      }
      // The journal moved this party's balance and no other. Clearing someone
      // else's document would make ageing disagree with the ledger.
      if (settled.partyId !== settlement.partyId) {
        throw new ValidationError(
          `${settled.number ?? 'That document'} belongs to a different party from this ${settlement.kind}.`,
        );
      }

      const already = await tx.allocation.aggregate({
        where: { settledId: settled.id },
        _sum: { amount: true },
      });
      const outstanding = Money.of(settled.grandTotal.toString()).minus(
        Money.of(already._sum.amount?.toString() ?? '0'),
      );

      if (amount.greaterThan(outstanding)) {
        throw new ValidationError(
          `${settled.number ?? 'That document'} has ${outstanding.toString()} outstanding, ` +
            `so ${amount.toString()} cannot be applied to it.`,
        );
      }

      // Upsert: applying more of the same receipt to the same invoice amends
      // the existing row, so "how much of this receipt went to that invoice"
      // always has one answer.
      await tx.allocation.upsert({
        where: {
          settlementId_settledId: { settlementId: settlement.id, settledId: settled.id },
        },
        create: {
          companyId: input.companyId,
          settlementId: settlement.id,
          settlementDate: settlement.voucherDate,
          settledId: settled.id,
          settledDate: settled.voucherDate,
          amount: amount.toString(),
          allocatedBy: input.actorId,
        },
        update: { amount: amount.toString(), allocatedBy: input.actorId },
      });
    }

    const applied = await tx.allocation.aggregate({
      where: { settlementId: settlement.id },
      _sum: { amount: true },
    });
    const allocated = Money.of(applied._sum.amount?.toString() ?? '0');

    this.logger.log(
      `Applied ${allocated.toString()} of ${settlement.kind} ${settlement.number} across ${input.lines.length} document(s)`,
    );

    return {
      allocated: allocated.toString(),
      // Money on account: received, not yet applied to anything.
      unapplied: total.minus(allocated).toString(),
    };
  }

  /**
   * Removes an application without touching the journal — which is the point.
   * The money still arrived; it simply is not attributed to that invoice.
   */
  async unallocate(tx: TenantClient, settlementId: string, settledId: string): Promise<void> {
    await tx.allocation.deleteMany({ where: { settlementId, settledId } });
  }
}
