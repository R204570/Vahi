import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { gstinSchema, panSchema, stateCodeFromGstin } from '@vahi/contracts';
import { z } from 'zod';
import { TenantDb } from '../../../kernel/db/tenant-db.service.js';
import { ConflictError, NotFoundError, UnauthenticatedError } from '../../../kernel/errors/domain-error.js';
import { RequirePermission } from '../../../kernel/http/auth.guard.js';
import { currentPrincipal } from '../../../kernel/http/request-context.js';
import { ProtectedFields } from '../../../kernel/crypto/protected-fields.service.js';
import { zodBody } from '../../../kernel/http/zod.pipe.js';

const createPartySchema = z.object({
  name: z.string().trim().min(2).max(200),
  legalName: z.string().trim().max(200).nullish(),
  role: z.enum(['customer', 'supplier', 'both']),
  gstin: gstinSchema.nullish(),
  pan: panSchema.nullish(),
  email: z.string().trim().toLowerCase().email().nullish(),
  phone: z.string().trim().max(20).nullish(),
  billingAddress: z.record(z.unknown()).default({}),
  paymentTermsDays: z.number().int().min(0).max(365).default(30),
  creditLimit: z.string().regex(/^\d+(\.\d{1,4})?$/).nullish(),
  isComposition: z.boolean().default(false),
  notes: z.string().trim().max(2000).nullish(),
});

@Controller('api/v1/parties')
export class PartyController {
  constructor(
    private readonly db: TenantDb,
    private readonly protect: ProtectedFields,
  ) {}

  @Get()
  @RequirePermission('party:read')
  async list(@Query() query: Record<string, string>) {
    const principal = this.principal();
    const search = query.q?.trim();

    return this.db.withCompany(principal, async (tx) => {
      const rows = await tx.party.findMany({
        where: {
          archivedAt: null,
          ...(query.role ? { role: { in: [query.role as never, 'both'] } } : {}),
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: 'insensitive' } },
                  { code: { contains: search, mode: 'insensitive' } },
                  { gstin: { contains: search.toUpperCase() } },
                ],
              }
            : {}),
        },
        orderBy: { name: 'asc' },
        take: Math.min(Number(query.limit ?? 50), 200),
        select: {
          id: true,
          code: true,
          name: true,
          role: true,
          gstin: true,
          stateCode: true,
          email: true,
          phone: true,
          paymentTermsDays: true,
          creditLimit: true,
          ledgerAccountId: true,
        },
      });

      return {
        items: rows.map((p) => ({ ...p, creditLimit: p.creditLimit?.toString() ?? null })),
        nextCursor: null,
        prevCursor: null,
      };
    });
  }

  @Get(':id/statement')
  @RequirePermission('party:read')
  async statement(@Param('id') id: string) {
    const principal = this.principal();

    return this.db.withCompany(principal, async (tx) => {
      const party = await tx.party.findFirst({
        where: { id },
        select: { id: true, name: true, ledgerAccountId: true },
      });
      if (!party) throw new NotFoundError('That party');

      /**
       * A party statement is just its ledger account's postings. This is the
       * payoff for making every party a ledger account at creation: there is no
       * separate receivables subsystem to reconcile against the books, because
       * there is no separate subsystem.
       */
      const lines = await tx.journalLine.findMany({
        where: { accountId: party.ledgerAccountId },
        orderBy: [{ voucherDate: 'asc' }],
        take: 500,
        select: {
          voucherDate: true,
          debit: true,
          credit: true,
          narration: true,
          voucher: { select: { number: true, kind: true } },
        },
      });

      return {
        party: { id: party.id, name: party.name },
        lines: lines.map((l) => ({
          date: l.voucherDate.toISOString().slice(0, 10),
          number: l.voucher.number,
          kind: l.voucher.kind,
          debit: l.debit.toString(),
          credit: l.credit.toString(),
          narration: l.narration,
        })),
      };
    });
  }

  @Post()
  @RequirePermission('party:create')
  async create(@Body(zodBody(createPartySchema)) input: z.infer<typeof createPartySchema>) {
    const principal = this.principal();

    return this.db.withCompany(principal, async (tx) => {
      const existing = await tx.party.findFirst({
        where: { name: input.name, archivedAt: null },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictError(
          `A party named "${input.name}" is already on file. Open it instead of creating a second one.`,
        );
      }

      // Allocated under a row lock inside this transaction. COUNT(*) collided
      // under concurrency and reused codes after archival — and a reused party
      // code is one that already appears on a printed document.
      const [allocated] = await tx.$queryRaw<Array<{ allocate_code: string }>>`
        SELECT masters.allocate_code(${principal.companyId}::uuid, 'party', 'P-', 4)`;
      const code = allocated?.allocate_code;
      if (!code) throw new Error('Party code allocation returned nothing');

      // Trade Receivables for customers, Trade Payables for suppliers — a party
      // that is both gets a receivable account, since that is where the exposure is.
      const groupName = input.role === 'supplier' ? 'Trade Payables' : 'Trade Receivables';
      const group = await tx.accountGroup.findFirstOrThrow({
        where: { name: groupName },
        select: { id: true },
      });

      const account = await tx.ledgerAccount.create({
        data: {
          companyId: principal.companyId!,
          groupId: group.id,
          code: `${input.role === 'supplier' ? 'C' : 'D'}-${code.replace(/^P-/, '')}`,
          name: input.name,
          accountKind: 'party',
        },
        select: { id: true },
      });

      // SEC-6.3 — the PAN is sealed, with a blind index for exact-match lookup.
      const pan = input.pan
        ? await this.protect.sealPan(input.pan, principal.organizationId)
        : null;

      const party = await tx.party.create({
        data: {
          companyId: principal.companyId!,
          code,
          name: input.name,
          legalName: input.legalName ?? null,
          role: input.role,
          gstin: input.gstin ?? null,
          // The state code is embedded in the GSTIN, so deriving it removes a
          // field the user can contradict.
          stateCode: input.gstin ? stateCodeFromGstin(input.gstin) : null,
          ...(pan ? { pan: pan.sealed, panBidx: pan.blindIndex } : {}),
          email: input.email ?? null,
          phone: input.phone ?? null,
          billingAddress: input.billingAddress as never,
          ledgerAccountId: account.id,
          paymentTermsDays: input.paymentTermsDays,
          creditLimit: input.creditLimit ?? null,
          isComposition: input.isComposition,
          notes: input.notes ?? null,
          createdBy: principal.userId,
          updatedBy: principal.userId,
        },
        select: { id: true, code: true, name: true, ledgerAccountId: true },
      });

      return party;
    });
  }

  private principal() {
    const principal = currentPrincipal();
    if (!principal) throw new UnauthenticatedError();
    if (!principal.companyId) throw new NotFoundError('No company is selected');
    return principal;
  }
}
