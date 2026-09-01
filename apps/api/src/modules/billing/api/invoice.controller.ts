import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { Money, pageQuerySchema, voucherKindSchema, voucherStatusSchema } from '@vahi/contracts';
import { z } from 'zod';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';
import { LEDGER_PORT, type LedgerPort } from '../../ledger/contracts/ledger.port.js';

const lineSchema = z.object({
  lineNo: z.number().int().positive(),
  itemId: z.string().uuid().nullish(),
  description: z.string().trim().min(1).max(500),
  hsnCode: z.string().trim().max(8).nullish(),
  uqc: z.string().length(3).nullish(),
  quantity: z.string().regex(/^-?\d+(\.\d{1,4})?$/),
  rate: z.string().regex(/^-?\d+(\.\d{1,4})?$/),
  discountPct: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  discountAmount: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  gstRate: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
  godownId: z.string().uuid().nullish(),
  costCentreId: z.string().uuid().nullish(),
});

const createInvoiceSchema = z.object({
  kind: voucherKindSchema.default('sales_invoice'),
  financialYearId: z.string().uuid(),
  voucherDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  partyId: z.string().uuid(),
  gstRegistrationId: z.string().uuid().nullish(),
  placeOfSupply: z.string().length(2).nullish(),
  isReverseCharge: z.boolean().default(false),
  isExport: z.boolean().default(false),
  exportType: z.enum(['with_lut', 'with_payment']).nullish(),
  reference: z.string().trim().max(120).nullish(),
  narration: z.string().trim().max(1000).nullish(),
  supersedesId: z.string().uuid().nullish(),
  lines: z.array(lineSchema).min(1),
  /** Post immediately, or keep it as an editable draft. */
  post: z.boolean().default(true),
});

@Controller('api/v1/invoices')
export class InvoiceController {
  constructor(
    private readonly db: TenantDb,
    @Inject(LEDGER_PORT) private readonly ledger: LedgerPort,
  ) {}

  @Get()
  @RequirePermission('invoice:read')
  async list(@Query() query: Record<string, string>) {
    const principal = this.principal();
    const page = pageQuerySchema.parse(query);
    const status = query.status ? voucherStatusSchema.parse(query.status) : null;

    return this.db.withCompany(principal, async (tx) => {
      /**
       * TR-5.4 — keyset pagination, never OFFSET. The cursor is the last row's
       * (date, id): stable under concurrent inserts, and it does not get slower
       * on page 400 the way OFFSET does.
       */
      const cursor = page.cursor ? decodeCursor(page.cursor) : null;

      const rows = await tx.voucher.findMany({
        where: {
          companyId: principal.companyId!,
          kind: { in: ['sales_invoice', 'credit_note', 'bill_of_supply', 'export_invoice'] },
          // Validated rather than cast: an unknown value used to reach Prisma
          // and come back as a 500 instead of a 422 naming the bad field.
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
          kind: true,
          status: true,
          voucherDate: true,
          dueDate: true,
          grandTotal: true,
          taxTotal: true,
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
  @RequirePermission('invoice:read')
  async detail(@Param('id') id: string) {
    const principal = this.principal();

    const invoice = await this.db.withCompany(principal, async (tx) =>
      tx.voucher.findFirst({
        where: { id },
        select: {
          id: true,
          number: true,
          kind: true,
          status: true,
          voucherDate: true,
          dueDate: true,
          placeOfSupply: true,
          reference: true,
          narration: true,
          subtotal: true,
          discountTotal: true,
          taxTotal: true,
          cessTotal: true,
          roundOff: true,
          grandTotal: true,
          party: { select: { id: true, name: true, gstin: true, billingAddress: true } },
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
              taxes: { select: { component: true, rate: true, amount: true } },
            },
          },
        },
      }),
    );

    if (!invoice) throw new NotFoundError('That invoice');

    /**
     * Everything Rule 46 requires on the face of a tax invoice, fetched here
     * rather than assembled in the browser: the supplier's own name, address
     * and GSTIN are not optional decoration, and an invoice missing them is not
     * a valid document however correct its arithmetic.
     */
    const [company, journal, allocations] = await this.db.withCompany(principal, async (tx) => {
      return Promise.all([
        tx.company.findFirstOrThrow({
          where: { id: principal.companyId! },
          select: {
            legalName: true,
            tradeName: true,
            branding: true,
            gstRegistrations: {
              select: { gstin: true, stateCode: true, legalName: true, address: true, isPrimary: true },
            },
          },
        }),
        // The accounting view. Shown beside the commercial one because "which
        // accounts did this touch" is the question an auditor opens with, and
        // making them derive it from the totals wastes their afternoon.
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
        // What has settled it, so the document says whether it is still owed.
        tx.allocation.findMany({
          where: { settledId: id },
          orderBy: { allocatedAt: 'asc' },
          select: {
            amount: true,
            allocatedAt: true,
            settlement: { select: { id: true, number: true, voucherDate: true, kind: true } },
          },
        }),
      ]);
    });

    const settled = Money.sum(allocations.map((a) => Money.of(a.amount.toString())));

    return {
      ...invoice,
      voucherDate: invoice.voucherDate.toISOString().slice(0, 10),
      dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? null,
      subtotal: invoice.subtotal.toString(),
      discountTotal: invoice.discountTotal.toString(),
      taxTotal: invoice.taxTotal.toString(),
      cessTotal: invoice.cessTotal.toString(),
      roundOff: invoice.roundOff.toString(),
      grandTotal: invoice.grandTotal.toString(),
      supplier: {
        legalName: company.gstRegistrations[0]?.legalName ?? company.legalName,
        tradeName: company.tradeName,
        gstin: company.gstRegistrations.find((g) => g.isPrimary)?.gstin ?? null,
        stateCode: company.gstRegistrations.find((g) => g.isPrimary)?.stateCode ?? null,
        address: company.gstRegistrations.find((g) => g.isPrimary)?.address ?? {},
        branding: company.branding,
      },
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
      outstanding: Money.of(invoice.grandTotal.toString()).minus(settled).toString(),
      lines: invoice.lines.map((l) => ({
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
  @RequirePermission('invoice:post', 'invoice:create')
  async create(@Body(zodBody(createInvoiceSchema)) input: z.infer<typeof createInvoiceSchema>) {
    const principal = this.principal();

    const draft = {
      kind: input.kind,
      companyId: principal.companyId!,
      financialYearId: input.financialYearId,
      voucherDate: input.voucherDate,
      dueDate: input.dueDate ?? null,
      partyId: input.partyId,
      gstRegistrationId: input.gstRegistrationId ?? null,
      placeOfSupply: input.placeOfSupply ?? null,
      isReverseCharge: input.isReverseCharge,
      isExport: input.isExport,
      exportType: input.exportType ?? null,
      reference: input.reference ?? null,
      narration: input.narration ?? null,
      supersedesId: input.supersedesId ?? null,
      lines: input.lines.map((l) => ({
        ...l,
        discountPct: l.discountPct ?? '0',
        discountAmount: l.discountAmount ?? '0',
        gstRate: l.gstRate ?? '0',
      })),
    };

    // TR-4.1.2 — posting runs SERIALIZABLE across number allocation, the journal
    // write and the outbox insert, and retries on a serialization conflict.
    if (!input.post) {
      return this.db.withCompany(principal, (tx) =>
        this.ledger.saveDraft(tx, { draft, actorId: principal.userId }),
      );
    }

    return this.db.posting(principal, (tx) =>
      this.ledger.post(tx, { draft, actorId: principal.userId }),
    );
  }

  private principal() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) {
      throw new NotFoundError('No company is selected. Choose one before creating documents');
    }
    return principal;
  }
}

/** Opaque to the client on purpose — the shape is ours to change. */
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
