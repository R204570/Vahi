import { Injectable } from '@nestjs/common';
import type { TaxComponent } from '@vahi/contracts';
import { NotFoundError } from '../../../kernel/errors/domain-error.js';
import type { TenantClient } from '../../../kernel/db/tenant-db.service.js';
import type { PostingAccounts } from '../../../kernel/registry/voucher-type.registry.js';
import { SYSTEM_ACCOUNT_CODES } from '../contracts/accounts.js';

/**
 * Resolves the system accounts a posting needs, by their stable codes.
 *
 * Voucher types name accounts by role — "the receivable account", "the CGST
 * output account" — never by id. That is what lets one company rename
 * "Sundry Debtors" to "Trade Receivables" without breaking every document type.
 */

export { SYSTEM_ACCOUNT_CODES } from '../contracts/accounts.js';

@Injectable()
export class ChartOfAccountsResolver {
  async resolve(
    tx: TenantClient,
    companyId: string,
    partyId: string | null,
  ): Promise<PostingAccounts> {
    const accounts = await tx.ledgerAccount.findMany({
      where: { companyId, archivedAt: null },
      select: { id: true, code: true },
    });

    const byCode = new Map(accounts.map((a) => [a.code, a.id]));

    const need = (code: string): string => {
      const id = byCode.get(code);
      if (!id) {
        throw new NotFoundError(
          `System account ${code}. The company's chart of accounts is incomplete — ` +
            `re-run provisioning for this company`,
        );
      }
      return id;
    };

    // A party posts to its own control account, so a customer statement is one
    // query rather than a join through every document type.
    let partyAccountId: string | null = null;
    if (partyId) {
      const party = await tx.party.findFirst({
        where: { id: partyId, companyId },
        select: { ledgerAccountId: true },
      });
      partyAccountId = party?.ledgerAccountId ?? null;
    }

    const taxOutput: Record<TaxComponent, string> = {
      cgst: need(SYSTEM_ACCOUNT_CODES.cgstOutput),
      sgst: need(SYSTEM_ACCOUNT_CODES.sgstOutput),
      igst: need(SYSTEM_ACCOUNT_CODES.igstOutput),
      cess: need(SYSTEM_ACCOUNT_CODES.cessOutput),
      tds: need(SYSTEM_ACCOUNT_CODES.tdsPayable),
      tcs: need(SYSTEM_ACCOUNT_CODES.tcsPayable),
    };

    const taxInput: Record<TaxComponent, string> = {
      cgst: need(SYSTEM_ACCOUNT_CODES.cgstInput),
      sgst: need(SYSTEM_ACCOUNT_CODES.sgstInput),
      igst: need(SYSTEM_ACCOUNT_CODES.igstInput),
      cess: need(SYSTEM_ACCOUNT_CODES.cessInput),
      tds: need(SYSTEM_ACCOUNT_CODES.tdsReceivable),
      tcs: need(SYSTEM_ACCOUNT_CODES.tcsReceivable),
    };

    return {
      receivable: need(SYSTEM_ACCOUNT_CODES.receivable),
      payable: need(SYSTEM_ACCOUNT_CODES.payable),
      sales: need(SYSTEM_ACCOUNT_CODES.sales),
      purchases: need(SYSTEM_ACCOUNT_CODES.purchases),
      cash: need(SYSTEM_ACCOUNT_CODES.cash),
      roundOff: need(SYSTEM_ACCOUNT_CODES.roundOff),
      taxOutput,
      taxInput,
      partyAccountId,
      resolve: need,
    };
  }
}
