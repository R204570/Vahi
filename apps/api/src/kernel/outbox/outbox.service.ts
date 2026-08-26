import { Injectable, Logger } from '@nestjs/common';
import type { TenantClient } from '../db/tenant-db.service.js';

/**
 * The transactional outbox (Architecture §7.2).
 *
 * A domain event is written in the *same transaction* as the state change it
 * describes. There is no moment where the invoice exists but the event does
 * not, or the reverse — which is exactly the failure mode that "save, then
 * publish to a queue" produces about once a week under load, and which is
 * impossible to reason about after the fact.
 *
 * Publication is a separate concern, handled by the relay.
 */

export interface DomainEvent<T = unknown> {
  readonly type: string;
  readonly version: number;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly companyId: string | null;
  /** Identifiers and a minimal payload — never a whole aggregate. */
  readonly payload: T;
  readonly metadata?: Record<string, unknown>;
}

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  /**
   * Enrol an event for publication. Must be called with the transaction client
   * of the operation that caused it — passing the ambient client would reopen
   * the dual-write hole this exists to close.
   */
  async emit(tx: TenantClient, event: DomainEvent): Promise<void> {
    await tx.outboxEvent.create({
      data: {
        eventType: event.type,
        eventVersion: event.version,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        companyId: event.companyId,
        payload: event.payload as never,
        metadata: (event.metadata ?? {}) as never,
      },
    });
  }

  async emitAll(tx: TenantClient, events: readonly DomainEvent[]): Promise<void> {
    if (events.length === 0) return;
    await tx.outboxEvent.createMany({
      data: events.map((event) => ({
        eventType: event.type,
        eventVersion: event.version,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        companyId: event.companyId,
        payload: event.payload as never,
        metadata: (event.metadata ?? {}) as never,
      })),
    });
  }
}

/** The core event catalogue (Architecture §7.3). */
export const EVENTS = {
  InvoicePosted: 'billing.InvoicePosted',
  InvoiceAmended: 'billing.InvoiceAmended',
  InvoiceVoided: 'billing.InvoiceVoided',
  PurchaseBillPosted: 'purchases.PurchaseBillPosted',
  PaymentAllocated: 'payments.PaymentAllocated',
  IrnGenerated: 'e-invoicing.IrnGenerated',
  IrnFailed: 'e-invoicing.IrnFailed',
  EwayBillGenerated: 'e-invoicing.EwayBillGenerated',
  EwayBillExpiring: 'e-invoicing.EwayBillExpiring',
  Gstr2bImported: 'gst-compliance.Gstr2bImported',
  ReturnFiled: 'gst-compliance.ReturnFiled',
  BankTransactionImported: 'banking.BankTransactionImported',
  DepreciationPosted: 'assets.DepreciationPosted',
  PeriodLocked: 'ledger.PeriodLocked',
  PeriodUnlocked: 'ledger.PeriodUnlocked',
  CompanyProvisioned: 'tenancy.CompanyProvisioned',
  VoucherPosted: 'ledger.VoucherPosted',
} as const;

export type EventType = (typeof EVENTS)[keyof typeof EVENTS];
