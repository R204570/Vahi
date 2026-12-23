import type { VoucherKind, VoucherStatus } from '@vahi/contracts';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import type { VoucherDraft } from '../../../kernel/registry/voucher-type.registry.js';

/**
 * ledger · PUBLIC CONTRACT
 *
 * Owned tables: ledger.vouchers, ledger.voucher_lines, ledger.line_taxes,
 * ledger.journal_lines, ledger.period_locks.
 *
 * Emits: ledger.VoucherPosted, ledger.PeriodLocked, ledger.PeriodUnlocked.
 * Consumes: nothing. Architecture §5 rule 2 — everything accounting-related
 * depends on ledger, never the reverse.
 */

export interface PostedVoucher {
  readonly id: string;
  readonly number: string;
  readonly kind: VoucherKind | string;
  readonly status: VoucherStatus;
  readonly voucherDate: string;
  readonly grandTotal: string;
  readonly taxTotal: string;
  readonly subtotal: string;
  readonly partyId: string | null;
}

export interface AccountBalance {
  readonly accountId: string;
  readonly code: string;
  readonly name: string;
  readonly debit: string;
  readonly credit: string;
  /** Signed by the account's normal balance, so a reader does not have to think. */
  readonly balance: string;
  readonly drCr: 'DR' | 'CR';
}

export interface LedgerPort {
  /**
   * Posts a draft. Runs inside the caller's transaction so that billing's write
   * and the journal are one atomic unit (Architecture §7.1 — a port call is the
   * permitted mechanism for a same-transaction write).
   */
  post(tx: TenantClient, input: PostVoucherInput): Promise<PostedVoucher>;

  /** Saves without posting: no number, no journal, freely editable. */
  saveDraft(tx: TenantClient, input: PostVoucherInput): Promise<{ id: string }>;

  /**
   * Undoes a posted entry by posting its mirror image on the same date. Nothing
   * is edited or deleted, so the books show both the entry and its undoing.
   *
   * For entries that carry no tax. A document that does is undone by the
   * document the law names for it — a credit note, a debit note.
   */
  reverse(tx: TenantClient, input: ReverseVoucherInput): Promise<PostedVoucher>;

  balanceOf(tx: TenantClient, companyId: string, accountId: string, asOf?: string): Promise<AccountBalance>;

  isPeriodLocked(tx: TenantClient, companyId: string, date: string): Promise<boolean>;
}

export interface PostVoucherInput {
  readonly draft: VoucherDraft;
  readonly actorId: string;
  readonly idempotencyKey?: string | null;
}

export interface ReverseVoucherInput {
  readonly voucherId: string;
  readonly actorId: string;
  readonly narration: string;
}

export const LEDGER_PORT = Symbol('LEDGER_PORT');
export const LEDGER_MODULE = 'ledger';
