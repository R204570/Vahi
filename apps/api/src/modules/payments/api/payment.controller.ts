import { Money } from '@vahi/contracts';
import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';
import { LEDGER_PORT, type LedgerPort } from '../../ledger/contracts/ledger.port.js';
import { AllocationService } from '../application/allocation.service.js';

const money = z.string().regex(/^\d+(\.\d{1,4})?$/, 'Enter an amount like 1500 or 1500.50');

const settlementKind = z.enum(['receipt', 'payment']);

const createReceiptSchema = z.object({
  kind: settlementKind.default('receipt'),
  financialYearId: z.string().uuid(),
  voucherDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  partyId: z.string().uuid(),
  /** The bank or cash account the money actually moved through. */
  bankAccountId: z.string().uuid(),
  amount: money,
  reference: z.string().trim().max(120).nullish(),
  narration: z.string().trim().max(1000).nullish(),
  /**
   * Which documents this clears. Optional: money can be received before anyone
   * knows what it is for, and forcing an allocation would mean inventing one.
   */
  allocations: z
    .array(z.object({ voucherId: z.string().uuid(), amount: money }))
    .default([]),
});

@Controller('api/v1/receipts')
export class PaymentController {
  constructor(
    private readonly db: TenantDb,
    private readonly allocations: AllocationService,
    @Inject(LEDGER_PORT) private readonly ledger: LedgerPort,
  ) {}

  @Get()
  @RequirePermission('payment:read')
  async list(@Query() query: Record<string, string>) {
    const principal = this.principal();
    const only = settlementKind.optional().parse(query.kind);

    return this.db.withCompany(principal, async (tx) => {
      const rows = await tx.voucher.findMany({
        where: {
          companyId: principal.companyId!,
          kind: only ?? { in: ['receipt', 'payment', 'contra'] },
        },
        orderBy: [{ voucherDate: 'desc' }, { id: 'desc' }],
        take: Math.min(Number(query.limit ?? 50), 200),
        select: {
          id: true,
          number: true,
          kind: true,
          status: true,
          voucherDate: true,
          reference: true,
          grandTotal: true,
          party: { select: { id: true, name: true } },
          settlements: { select: { amount: true } },
        },
      });

      return {
        items: rows.map((v) => {
          const total = v.grandTotal.toString();
          const applied = Money.sum(v.settlements.map((a) => Money.of(a.amount.toString())));
          return {
            id: v.id,
            number: v.number,
            kind: v.kind,
            status: v.status,
            voucherDate: v.voucherDate.toISOString().slice(0, 10),
            reference: v.reference,
            amount: total,
            // Money on account: received, not yet attributed to an invoice.
            unapplied: Money.of(total).minus(applied).toString(),
            party: v.party,
          };
        }),
        nextCursor: null,
        prevCursor: null,
      };
    });
  }

  /**
   * What a party still owes, oldest first — the list a receipt is applied
   * against. Oldest first because that is how money is actually applied, and
   * because an ageing profile that let June be paid before April would not
   * match the cash.
   *
   * `kind` narrows it to what that money can clear: a party who is both a
   * customer and a supplier has documents on both sides.
   */
  @Get('outstanding/:partyId')
  @RequirePermission('payment:read')
  async outstanding(
    @Param('partyId') partyId: string,
    @Query('asOf') asOf?: string,
    @Query('kind') kind?: string,
  ) {
    const principal = this.principal();
    const settledBy = settlementKind.optional().parse(kind);

    return this.db.withCompany(principal, async (tx) => {
      const documents = await this.allocations.outstandingFor(
        tx,
        principal.companyId!,
        partyId,
        asOf,
        settledBy,
      );
      const total = Money.sum(documents.map((d) => Money.of(d.outstanding)));
      return { documents, totalOutstanding: total.toString() };
    });
  }

  @Post()
  @RequirePermission('payment:post', 'payment:create')
  async create(@Body(zodBody(createReceiptSchema)) input: z.infer<typeof createReceiptSchema>) {
    const principal = this.principal();

    const draft = {
      kind: input.kind,
      companyId: principal.companyId!,
      financialYearId: input.financialYearId,
      voucherDate: input.voucherDate,
      partyId: input.partyId,
      reference: input.reference ?? null,
      narration: input.narration ?? null,
      lines: [],
      // The bank leg travels as the draft's single posting; the voucher type
      // builds the other side from the party's control account.
      postings: [
        input.kind === 'receipt'
          ? { accountId: input.bankAccountId, debit: input.amount }
          : { accountId: input.bankAccountId, credit: input.amount },
      ],
    };

    /**
     * Posting and allocation share one transaction. A receipt that posted but
     * failed to apply would leave the invoice looking unpaid while the money
     * sat in the bank — the exact discrepancy someone spends an afternoon
     * chasing at month end.
     */
    return this.db.posting(principal, async (tx) => {
      const posted = await this.ledger.post(tx, { draft, actorId: principal.userId });

      const applied = input.allocations.length
        ? await this.allocations.allocate(tx, {
            companyId: principal.companyId!,
            settlementId: posted.id,
            settlementDate: posted.voucherDate,
            actorId: principal.userId,
            lines: input.allocations,
          })
        : { allocated: '0.0000', unapplied: posted.grandTotal };

      return { ...posted, ...applied };
    });
  }

  /** Applying an existing receipt, or moving it between invoices. */
  @Post(':id/allocate')
  @RequirePermission('payment:post')
  async allocate(
    @Param('id') id: string,
    @Body(zodBody(z.object({ allocations: z.array(z.object({ voucherId: z.string().uuid(), amount: money })) })))
    input: { allocations: Array<{ voucherId: string; amount: string }> },
  ) {
    const principal = this.principal();

    return this.db.withCompany(principal, async (tx) => {
      const settlement = await tx.voucher.findFirst({
        where: { id },
        select: { id: true, voucherDate: true },
      });
      if (!settlement) throw new NotFoundError('That receipt');

      return this.allocations.allocate(tx, {
        companyId: principal.companyId!,
        settlementId: settlement.id,
        settlementDate: settlement.voucherDate.toISOString().slice(0, 10),
        actorId: principal.userId,
        lines: input.allocations,
      });
    });
  }

  private principal() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) throw new NotFoundError('No company is selected');
    return principal;
  }
}
