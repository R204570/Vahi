/**
 * tax-engine · PUBLIC CONTRACT
 *
 * The only importable path into this module (TR-3.1.2). Billing, purchases and
 * gst-compliance all call through here.
 *
 * Owned tables: none. This module is pure computation — it holds no state and
 * writes nothing, which is why it can be called from inside a posting
 * transaction without widening it.
 *
 * The calculator itself lives in @vahi/contracts so the invoice editor can run
 * the same code the ledger posts with. Two implementations would drift, and the
 * drift would appear as a total that changes when the user presses Save.
 */
export type {
  ComponentAmount,
  DocumentTaxResult,
  LineTaxResult,
  SupplyContext,
  TaxableLine,
} from '@vahi/contracts';

export {
  computeDocument,
  computeLine,
  isReverseChargeApplicable,
  resolveSupplyType,
} from '@vahi/contracts';

export const TAX_ENGINE_MODULE = 'tax-engine';
