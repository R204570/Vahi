/**
 * ledger · PUBLIC CONTRACT — the system account vocabulary.
 *
 * Voucher types and provisioning both need to name accounts by role rather than
 * by id ("the CGST output account", not a UUID). That shared vocabulary is part
 * of the ledger's public contract, so it lives here rather than in
 * infrastructure/ where only the ledger could reach it.
 *
 * Codes are stable forever. A company may rename "Sundry Debtors" to "Trade
 * Receivables" and re-group it; the code is what the posting engine resolves.
 */
export const SYSTEM_ACCOUNT_CODES = {
  receivable: '1200',
  payable: '2100',
  sales: '4000',
  purchases: '5000',
  cash: '1000',
  bank: '1100',
  roundOff: '6900',
  stock: '1300',
  cgstOutput: '2210',
  sgstOutput: '2211',
  igstOutput: '2212',
  cessOutput: '2213',
  tdsPayable: '2220',
  tcsPayable: '2221',
  cgstInput: '1410',
  sgstInput: '1411',
  igstInput: '1412',
  cessInput: '1413',
  tdsReceivable: '1420',
  tcsReceivable: '1421',

  // Fixed assets at cost, one account per Schedule III line.
  land: '1500',
  buildings: '1510',
  plantMachinery: '1520',
  furniture: '1530',
  computers: '1540',
  vehicles: '1550',
  officeEquipment: '1560',
  accumulatedDepreciation: '1590',
  intangibles: '1600',
  accumulatedAmortisation: '1690',

  capital: '3000',
  profitOnAssetSale: '4600',
  depreciation: '6500',
  lossOnAssetSale: '6550',
} as const;

export type SystemAccountRole = keyof typeof SYSTEM_ACCOUNT_CODES;
