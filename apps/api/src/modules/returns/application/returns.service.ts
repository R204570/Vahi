import { Injectable } from '@nestjs/common';
import {
  addDays,
  financialYearOf,
  Money,
  todayInIst,
  toIsoDate,
  type IsoDate,
} from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import { ConflictError, NotFoundError, ValidationError } from '../../../kernel/errors/domain-error.js';
import { gstr1, gstr3b, problemsIn, type ReturnDocument, type Tax } from '../domain/gst-return.js';

const SALES = ['sales_invoice', 'export_invoice', 'bill_of_supply', 'credit_note'] as const;
const BILLS = ['purchase_bill', 'purchase_return', 'debit_note'] as const;

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface Period {
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly label: string;
}

/** The month, or for a quarterly filer the quarter it falls in. */
export function periodOf(month: string, quarterly: boolean): Period {
  const year = Number(month.slice(0, 4));
  const asked = Number(month.slice(5, 7)) - 1;
  const first = quarterly ? asked - (asked % 3) : asked;
  const last = quarterly ? first + 2 : first;
  const start = (y: number, m: number): IsoDate =>
    toIsoDate(new Date(Date.UTC(y, m, 1)));
  return {
    from: start(year, first),
    to: addDays(start(year, last + 1), -1),
    label: quarterly ? `${MONTHS[first]} to ${MONTHS[last]} ${year}` : `${MONTHS[first]} ${year}`,
  };
}

/** Reads the books. Everything it returns is worked out fresh, and never stored. */
@Injectable()
export class ReturnsService {
  async prepare(tx: TenantClient, companyId: string, month: string, registrationId: string | null) {
    const registrations = await tx.gstRegistration.findMany({
      where: { companyId },
      orderBy: [{ isPrimary: 'desc' }, { gstin: 'asc' }],
      select: {
        id: true,
        gstin: true,
        stateCode: true,
        isPrimary: true,
        filingFrequency: true,
        registrationType: true,
      },
    });
    const registration = registrationId
      ? registrations.find((r) => r.id === registrationId)
      : registrations[0];
    if (registrationId && !registration) throw new NotFoundError('That GSTIN');
    if (!registration) return { registrations: [], registration: null } as const;

    const quarterly = isQuarterly(registration);
    const period = periodOf(month, quarterly);
    // A document that names no GSTIN was raised under the main one.
    const mine = registration.isPrimary
      ? { OR: [{ gstRegistrationId: registration.id }, { gstRegistrationId: null }] }
      : { gstRegistrationId: registration.id };

    const documents = await this.documents(tx, companyId, period, mine);
    const sales = documents.filter((d) => (SALES as readonly string[]).includes(d.kind));
    const bills = documents.filter((d) => (BILLS as readonly string[]).includes(d.kind));
    const drafts = await tx.voucher.count({
      where: {
        companyId,
        ...mine,
        status: { in: ['draft', 'pending_approval'] },
        kind: { in: [...SALES, ...BILLS] },
        voucherDate: { gte: new Date(period.from), lte: new Date(period.to) },
      },
    });

    const problems = problemsIn(sales, bills);
    if (registration.registrationType === 'composition') {
      problems.unshift(
        'This GSTIN is under the composition scheme, which files CMP-08 and GSTR-4 instead. Vahi does not prepare those yet.',
      );
    }
    if (drafts > 0) {
      problems.push(`${drafts} draft${drafts === 1 ? ' is' : 's are'} not posted, so left out of these figures.`);
    }

    return {
      registrations: registrations.map((r) => ({ id: r.id, gstin: r.gstin, quarterly: isQuarterly(r) })),
      registration: { id: registration.id, gstin: registration.gstin, quarterly },
      period,
      closed: await this.closure(tx, companyId, period),
      over: period.to < todayInIst(),
      problems,
      gstr1: gstr1(sales, registration.stateCode),
      gstr3b: gstr3b(sales, bills, registration.stateCode),
    };
  }

  private async documents(
    tx: TenantClient,
    companyId: string,
    period: Period,
    mine: object,
  ): Promise<ReturnDocument[]> {
    const vouchers = await tx.voucher.findMany({
      where: {
        companyId,
        ...mine,
        kind: { in: [...SALES, ...BILLS] },
        status: { in: ['posted', 'cancelled'] },
        voucherDate: { gte: new Date(period.from), lte: new Date(period.to) },
      },
      orderBy: [{ voucherDate: 'asc' }, { number: 'asc' }],
      select: {
        kind: true,
        status: true,
        number: true,
        reference: true,
        voucherDate: true,
        placeOfSupply: true,
        isReverseCharge: true,
        isExport: true,
        exportType: true,
        grandTotal: true,
        party: { select: { name: true, gstin: true } },
        lines: {
          orderBy: { lineNo: 'asc' },
          select: {
            hsnCode: true,
            uqc: true,
            quantity: true,
            gstRate: true,
            taxableValue: true,
            itcEligible: true,
            item: { select: { uqc: true } },
            taxes: { select: { component: true, amount: true } },
          },
        },
      },
    });

    return vouchers.map((v) => {
      const isExport = v.isExport || v.kind === 'export_invoice';
      const withPayment = isExport && v.exportType === 'with_payment';
      return {
        number: v.number ?? '',
        reference: v.reference,
        kind: v.kind,
        cancelled: v.status === 'cancelled',
        date: toIsoDate(v.voucherDate),
        party: v.party,
        placeOfSupply: v.placeOfSupply,
        reverseCharge: v.isReverseCharge,
        isExport,
        withPayment,
        total: Money.of(v.grandTotal.toString()),
        lines: v.lines.map((line) => ({
          hsn: line.hsnCode,
          uqc: line.uqc ?? line.item?.uqc ?? null,
          quantity: Money.of(line.quantity.toString()),
          rate: isExport && !withPayment ? '0' : trimZeros(line.gstRate.toString()),
          taxable: Money.of(line.taxableValue.toString()),
          itcEligible: line.itcEligible,
          tax: taxOf(line.taxes),
        })),
      };
    });
  }

  private async closure(tx: TenantClient, companyId: string, period: Period) {
    const lock = await tx.periodLock.findFirst({
      where: {
        companyId,
        unlockedAt: null,
        lockedFrom: { lte: new Date(period.from) },
        lockedTo: { gte: new Date(period.to) },
      },
      select: { id: true, lockedAt: true },
    });
    return lock && { id: lock.id, on: toIsoDate(lock.lockedAt) };
  }

  /**
   * Shutting a filed period (F11 AC3). The database refuses any entry dated
   * inside it, so what was filed and what the books say stay the same thing.
   */
  async close(tx: TenantClient, companyId: string, period: { from: IsoDate; to: IsoDate }, actorId: string) {
    const refuse = (message: string): never => {
      throw new ValidationError(message, { to: [message] });
    };
    if (period.to < period.from) refuse('The period ends before it starts.');
    if (period.to >= todayInIst()) refuse('That period is not over yet.');
    if (financialYearOf(period.from).startYear !== financialYearOf(period.to).startYear) {
      refuse('Close one financial year at a time.');
    }
    if (await this.closure(tx, companyId, { ...period, label: '' })) {
      throw new ConflictError('That period is already closed.');
    }
    return tx.periodLock.create({
      data: {
        companyId,
        lockedFrom: new Date(period.from),
        lockedTo: new Date(period.to),
        reason: 'GST return filed',
        lockedBy: actorId,
      },
      select: { id: true },
    });
  }

  async reopen(tx: TenantClient, companyId: string, id: string, reason: string, actorId: string) {
    const lock = await tx.periodLock.findFirst({
      where: { id, companyId, unlockedAt: null },
      select: { id: true },
    });
    if (!lock) throw new NotFoundError('That closed period');
    return tx.periodLock.update({
      where: { id },
      data: { unlockedAt: new Date(), unlockedBy: actorId, unlockReason: reason },
      select: { id: true },
    });
  }
}

/** QRMP: returns each quarter, tax each month. */
const isQuarterly = (r: { filingFrequency: string }) => r.filingFrequency === 'qrmp';

/** 18.0000 is how it is stored; 18 is the rate. */
const trimZeros = (value: string) => (value.includes('.') ? value.replace(/\.?0+$/, '') : value);

function taxOf(taxes: ReadonlyArray<{ component: string; amount: { toString(): string } }>): Tax {
  const of = (...components: string[]) =>
    Money.sum(taxes.filter((t) => components.includes(t.component)).map((t) => Money.of(t.amount.toString())));
  return { igst: of('igst'), cgst: of('cgst'), sgst: of('sgst', 'utgst'), cess: of('cess') };
}
