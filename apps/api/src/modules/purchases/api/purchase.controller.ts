import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { Money, pageQuerySchema, voucherStatusSchema } from '@vahi/contracts';
import { z } from 'zod';
import { TenantDb, type TenantClient } from '../../../kernel/db/tenant-db.service.js';
import { NotFoundError, UnauthenticatedError, ValidationError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';
import { SYSTEM_ACCOUNT_CODES } from '../../ledger/contracts/accounts.js';
import { LEDGER_PORT, type LedgerPort } from '../../ledger/contracts/ledger.port.js';

const lineSchema = z.object({
  lineNo: z.number().int().positive(),
  itemId: z.string().uuid().nullish(),
  description: z.string().trim().min(1).max(500),
  hsnCode: z.string().trim().max(8).nullish(),
  uqc: z.string().length(3).nullish(),
  quantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
  rate: z.string().regex(/^\d+(\.\d{1,4})?$/),
  discountPct: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  gstRate: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  /** Expense-ledger mode: book straight to an account rather than to an item. */
  ledgerAccountId: z.string().uuid().nullish(),
  /** False when GST on this line cannot be claimed back (CGST Act s.17(5)). */
  itcEligible: z.boolean().default(true),
});

const createBillSchema = z.object({
  kind: z.enum(['purchase_bill', 'purchase_return', 'debit_note']).default('purchase_bill'),
  financialYearId: z.string().uuid(),
  voucherDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  partyId: z.string().uuid(),
  placeOfSupply: z.string().length(2),
  /** The supplier's bill number. GSTR-2B matches on it, so it is required. */
  reference: z.string().trim().min(1).max(120),
  isReverseCharge: z.boolean().default(false),
  narration: z.string().trim().max(1000).nullish(),
  supersedesId: z.string().uuid().nullish(),
  lines: z.array(lineSchema).min(1),
  post: z.boolean().default(true),
});

@Controller('api/v1/purchases')
export class PurchaseController {
  constructor(
    private readonly db: TenantDb,
    @Inject(LEDGER_PORT) private readonly ledger: LedgerPort,
  ) {}

  @Get()
  @RequirePermission('purchase:read')
  async list(@Query() query: Record<string, string>) {
    const principal = this.principal();
    const page = pageQuerySchema.parse(query);
    const status = query.status ? voucherStatusSchema.parse(query.status) : undefined;

    return this.db.withCompany(principal, async (tx) => {
      const cursor = page.cursor ? decodeCursor(page.cursor) : null;

      const rows = await tx.voucher.findMany({
        where: {
          companyId: principal.companyId!,
          kind: { in: ['purchase_bill', 'purchase_return', 'debit_note'] },
          ...(status ? { status } : {}),
          ...(cursor
            ? {
                OR: [
                  { voucherDate: { lt: new Date(cursor.date) } },
                  { voucherDate: new Date(cursor.date), id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ voucherDate: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
        select: {
          id: true,
          number: true,
          reference: true,
          kind: true,
          status: true,
          voucherDate: true,
          dueDate: true,
          grandTotal: true,
          taxTotal: true,
          isReverseCharge: true,
          party: { select: { id: true, name: true, gstin: true } },
        },
      });

      const hasMore = rows.length > page.limit;
      const items = hasMore ? rows.slice(0, page.limit) : rows;
      const last = items[items.length - 1];

      return {
        items: items.map((v) => ({
          ...v,
          voucherDate: v.voucherDate.toISOString().slice(0, 10),
          dueDate: v.dueDate?.toISOString().slice(0, 10) ?? null,
          grandTotal: v.grandTotal.toString(),
          taxTotal: v.taxTotal.toString(),
        })),
        nextCursor:
          hasMore && last
            ? encodeCursor({ date: last.voucherDate.toISOString().slice(0, 10), id: last.id })
            : null,
        prevCursor: null,
      };
    });
  }

  @Get(':id')
  @RequirePermission('purchase:read')
  async detail(@Param('id') id: string) {
    const principal = this.principal();

    const bill = await this.db.withCompany(principal, async (tx) =>
      tx.voucher.findFirst({
        where: { id },
        select: {
          id: true,
          number: true,
          reference: true,
          kind: true,
          status: true,
          voucherDate: true,
          dueDate: true,
          placeOfSupply: true,
          isReverseCharge: true,
          narration: true,
          subtotal: true,
          discountTotal: true,
          taxTotal: true,
          cessTotal: true,
          roundOff: true,
          grandTotal: true,
          party: { select: { id: true, name: true, gstin: true } },
          lines: {
            orderBy: { lineNo: 'asc' },
            select: {
              lineNo: true,
              description: true,
              hsnCode: true,
              quantity: true,
              rate: true,
              discountAmount: true,
              taxableValue: true,
              gstRate: true,
              itcEligible: true,
              taxes: { select: { component: true, rate: true, amount: true } },
            },
          },
        },
      }),
    );

    if (!bill) throw new NotFoundError('That bill');

    /**
     * The same two views the invoice document carries, for the same reason: a
     * bill is read to answer "which accounts did this touch" and "have we paid
     * it". On a purchase the first question has a second half — how much input
     * credit it carried — and that is only legible from the journal, because
     * the credit is an account balance rather than a field on the document.
     */
    const [journal, allocations] = await this.db.withCompany(principal, async (tx) =>
      Promise.all([
        tx.journalLine.findMany({
          where: { voucherId: id },
          orderBy: { lineNo: 'asc' },
          select: {
            lineNo: true,
            debit: true,
            credit: true,
            narration: true,
            account: { select: { code: true, name: true } },
          },
        }),
        // Payments made against this bill — the mirror of a receipt settling
        // an invoice, and the same allocation rows read from the other side.
        tx.allocation.findMany({
          where: { settledId: id },
          orderBy: { allocatedAt: 'asc' },
          select: {
            amount: true,
            allocatedAt: true,
            settlement: { select: { id: true, number: true, voucherDate: true, kind: true } },
          },
        }),
      ]),
    );

    const settled = Money.sum(allocations.map((a) => Money.of(a.amount.toString())));

    return {
      ...bill,
      cessTotal: bill.cessTotal.toString(),
      journal: journal.map((j) => ({
        lineNo: j.lineNo,
        code: j.account.code,
        name: j.account.name,
        debit: j.debit.toString(),
        credit: j.credit.toString(),
        narration: j.narration,
      })),
      allocations: allocations.map((a) => ({
        amount: a.amount.toString(),
        allocatedAt: a.allocatedAt.toISOString(),
        settlement: {
          id: a.settlement.id,
          number: a.settlement.number,
          kind: a.settlement.kind,
          voucherDate: a.settlement.voucherDate.toISOString().slice(0, 10),
        },
      })),
      settled: settled.toString(),
      outstanding: Money.of(bill.grandTotal.toString()).minus(settled).toString(),
      voucherDate: bill.voucherDate.toISOString().slice(0, 10),
      dueDate: bill.dueDate?.toISOString().slice(0, 10) ?? null,
      subtotal: bill.subtotal.toString(),
      discountTotal: bill.discountTotal.toString(),
      taxTotal: bill.taxTotal.toString(),
      roundOff: bill.roundOff.toString(),
      grandTotal: bill.grandTotal.toString(),
      lines: bill.lines.map((l) => ({
        ...l,
        quantity: l.quantity.toString(),
        rate: l.rate.toString(),
        discountAmount: l.discountAmount.toString(),
        taxableValue: l.taxableValue.toString(),
        gstRate: l.gstRate.toString(),
        taxes: l.taxes.map((t) => ({
          component: t.component,
          rate: t.rate.toString(),
          amount: t.amount.toString(),
        })),
      })),
    };
  }

  @Post()
  @RequirePermission('purchase:post', 'purchase:create')
  async create(@Body(zodBody(createBillSchema)) input: z.infer<typeof createBillSchema>) {
    const principal = this.principal();

    const draft = {
      kind: input.kind,
      companyId: principal.companyId!,
      financialYearId: input.financialYearId,
      voucherDate: input.voucherDate,
      dueDate: input.dueDate ?? null,
      partyId: input.partyId,
      placeOfSupply: input.placeOfSupply,
      isReverseCharge: input.isReverseCharge,
      // The supplier's number, not ours. Ours is allocated internally.
      reference: input.reference,
      narration: input.narration ?? null,
      supersedesId: input.supersedesId ?? null,
      lines: input.lines.map((l) => ({
        ...l,
        discountPct: l.discountPct ?? '0',
        discountAmount: '0',
        gstRate: l.gstRate ?? '0',
      })),
    };

    if (!input.post) {
      return this.db.withCompany(principal, async (tx) => {
        await this.assertLineAccounts(tx, input.lines);
        return this.ledger.saveDraft(tx, { draft, actorId: principal.userId });
      });
    }

    return this.db.posting(principal, async (tx) => {
      await this.assertLineAccounts(tx, input.lines);
      return this.ledger.post(tx, { draft, actorId: principal.userId });
    });
  }

  /**
   * A line may be booked to a cost or to a fixed asset, and to nothing else.
   *
   * The lookup runs under row-level security, so another company's account is
   * simply not found — which matters, because the foreign key on the journal
   * would accept it. Bank, tax and control accounts are refused: they are moved
   * by the documents that own them, and a bill line that moved one directly
   * would leave its statement disagreeing with the ledger.
   */
  private async assertLineAccounts(
    tx: TenantClient,
    lines: ReadonlyArray<z.infer<typeof lineSchema>>,
  ): Promise<void> {
    const ids = [...new Set(lines.flatMap((l) => (l.ledgerAccountId ? [l.ledgerAccountId] : [])))];
    if (ids.length === 0) return;

    const accounts = await tx.ledgerAccount.findMany({
      where: { id: { in: ids }, archivedAt: null },
      select: { id: true, code: true, accountKind: true, isSystem: true, group: { select: { nature: true } } },
    });
    const allowed = new Set(
      accounts
        .filter(
          (a) =>
            a.accountKind === 'fixed_asset' ||
            a.code === SYSTEM_ACCOUNT_CODES.purchases ||
            (a.accountKind === 'general' && a.group.nature === 'expense' && !a.isSystem),
        )
        .map((a) => a.id),
    );

    const errors: Record<string, string[]> = {};
    lines.forEach((line, index) => {
      if (line.ledgerAccountId && !allowed.has(line.ledgerAccountId)) {
        errors[`lines.${index}.ledgerAccountId`] = ['Choose an expense or a fixed asset account.'];
      }
    });
    if (Object.keys(errors).length > 0) {
      throw new ValidationError('A bill can only be booked to an expense or a fixed asset.', errors);
    }
  }

  private principal() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) {
      throw new NotFoundError('No company is selected. Choose one before recording bills');
    }
    return principal;
  }
}

function encodeCursor(value: { date: string; id: string }): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeCursor(cursor: string): { date: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    return { date: String(parsed.date), id: String(parsed.id) };
  } catch {
    throw new NotFoundError('That page cursor is not valid');
  }
}
