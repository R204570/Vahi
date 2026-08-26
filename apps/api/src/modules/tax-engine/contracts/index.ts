/**
 * tax-engine · PUBLIC CONTRACT
 *
 * The only importable path into this module (TR-3.1.2). Billing, purchases and
 * gst-compliance all call through here; none of them may reach into domain/.
 *
 * Owned tables: none. This module is pure computation — it holds no state and
 * writes nothing, which is why it can be called from inside a posting
 * transaction without widening it.
 */
export type {
  ComponentAmount,
  DocumentTaxResult,
  LineTaxResult,
  SupplyContext,
  TaxableLine,
} from '../domain/gst-calculator.js';

export {
  computeDocument,
  computeLine,
  isReverseChargeApplicable,
  resolveSupplyType,
} from '../domain/gst-calculator.js';

export const TAX_ENGINE_MODULE = 'tax-engine';
