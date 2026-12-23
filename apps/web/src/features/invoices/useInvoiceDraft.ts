import { computeDocument, type SupplyContext, type TaxableLine } from '@vahi/contracts';
import { useCallback, useMemo, useState } from 'react';

/**
 * The invoice being drafted, and its tax, computed as the user types.
 *
 * The computation is `computeDocument` from `@vahi/contracts` — *the same
 * function the posting engine runs on the server*. That is the whole point of
 * moving it into the shared package: the total shown while typing and the total
 * written to the ledger come from one implementation, so they cannot disagree.
 *
 * A second implementation in the browser would drift, and it would drift
 * silently — the user would see one figure, press Save, and be shown another.
 * For an invoice, that is not a rendering bug, it is a document they have
 * already read out to a customer over the phone.
 */

export interface DraftLine {
  /** Local only — React keys and row identity. Never sent. */
  readonly key: string;
  itemId: string | null;
  description: string;
  hsnCode: string;
  quantity: string;
  rate: string;
  discountPct: string;
  gstRate: string;
  uqc: string | null;
  /** Bills only: the account it is booked to. Null is ordinary purchases. */
  ledgerAccountId: string | null;
  /** Bills only: false when the law blocks the credit, as on most cars. */
  itcEligible: boolean;
}

export interface DraftState {
  partyId: string | null;
  placeOfSupply: string;
  voucherDate: string;
  dueDate: string;
  reference: string;
  narration: string;
  isExport: boolean;
  lines: DraftLine[];
}

let sequence = 0;
export function blankLine(): DraftLine {
  sequence += 1;
  return {
    key: `line-${sequence}`,
    itemId: null,
    description: '',
    hsnCode: '',
    quantity: '1',
    rate: '',
    discountPct: '0',
    gstRate: '18',
    uqc: null,
    ledgerAccountId: null,
    itcEligible: true,
  };
}

export function useInvoiceDraft(initial: Partial<DraftState> = {}) {
  const [draft, setDraft] = useState<DraftState>(() => ({
    partyId: null,
    placeOfSupply: '',
    voucherDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    reference: '',
    narration: '',
    isExport: false,
    lines: [blankLine()],
    ...initial,
  }));

  const set = useCallback(<K extends keyof DraftState>(key: K, value: DraftState[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  }, []);

  const setLine = useCallback((key: string, patch: Partial<DraftLine>) => {
    setDraft((d) => ({
      ...d,
      lines: d.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    }));
  }, []);

  const addLine = useCallback(() => {
    setDraft((d) => ({ ...d, lines: [...d.lines, blankLine()] }));
  }, []);

  const removeLine = useCallback((key: string) => {
    setDraft((d) => ({
      // Never leave the table with no rows — an empty editor looks broken and
      // gives the user nothing to type into.
      ...d,
      lines: d.lines.length === 1 ? [blankLine()] : d.lines.filter((l) => l.key !== key),
    }));
  }, []);

  /**
   * Tax, recomputed on every change.
   *
   * Cheap enough to do synchronously: it is arithmetic over the lines on screen,
   * with no I/O. Debouncing it would introduce a window where the figure on
   * screen is stale, which is worse than the work it saves.
   */
  const tax = useMemo(() => {
    const supplierState = draft.placeOfSupply || '27';

    const context: SupplyContext = {
      // Filled from the company's GSTIN by the caller; falls back so the
      // preview still computes before a company is fully set up.
      supplierStateCode: supplierState,
      placeOfSupply: draft.placeOfSupply || supplierState,
      isExport: draft.isExport,
      exportType: draft.isExport ? 'with_lut' : null,
      roundingPolicy: 'nearest_1',
    };

    const lines: TaxableLine[] = draft.lines
      // Numbered before filtering, so each result finds its own row again.
      .map((line, index) => ({ line, lineNo: index + 1 }))
      // A half-typed row must not poison the total with NaN.
      .filter(({ line }) => isNumeric(line.quantity) && isNumeric(line.rate))
      .map(({ line, lineNo }) => ({
        lineNo,
        quantity: line.quantity,
        rate: line.rate,
        discountPct: isNumeric(line.discountPct) ? line.discountPct : '0',
        gstRate: isNumeric(line.gstRate) ? line.gstRate : '0',
      }));

    return computeDocument(lines, context);
  }, [draft.lines, draft.placeOfSupply, draft.isExport]);

  /** Which of the rules the server will apply are not satisfied yet. */
  const problems = useMemo(() => {
    const found: string[] = [];
    if (!draft.partyId) found.push('Choose a customer.');
    if (!draft.placeOfSupply && !draft.isExport) {
      found.push('Place of supply decides CGST/SGST against IGST, so it is required.');
    }
    const usable = draft.lines.filter((l) => l.description.trim() && isNumeric(l.rate));
    if (usable.length === 0) found.push('Add at least one line with a description and a rate.');
    if (draft.lines.some((l) => isNumeric(l.quantity) && Number(l.quantity) <= 0)) {
      found.push('Quantity must be more than zero on every line.');
    }
    return found;
  }, [draft]);

  return { draft, set, setLine, addLine, removeLine, tax, problems, setDraft };
}

/** Accepts a partially typed decimal — "12." is on its way to being a number. */
function isNumeric(value: string): boolean {
  return value.trim() !== '' && /^-?\d*\.?\d*$/.test(value.trim()) && !Number.isNaN(Number(value));
}

/** Supply state for the preview, so the split shown matches what will post. */
export function supplyContextFor(
  supplierStateCode: string | null,
  draft: DraftState,
): SupplyContext {
  const supplier = supplierStateCode ?? draft.placeOfSupply ?? '27';
  return {
    supplierStateCode: supplier,
    placeOfSupply: draft.placeOfSupply || supplier,
    isExport: draft.isExport,
    exportType: draft.isExport ? 'with_lut' : null,
    roundingPolicy: 'nearest_1',
  };
}
