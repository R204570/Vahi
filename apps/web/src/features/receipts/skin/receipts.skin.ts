import type { PageSkin } from '../../../ui/skins/skin.ts';

export const receiptsSkin: PageSkin = {
  page: 'receipts',
  density: 'dense',
  surfaces: {
    'table-card': { border: 'none', radius: 'lg', elevation: 2 },
  },
};

/**
 * The receipt screen is a decision, not a data-entry grid: which invoices does
 * this money clear? Comfortable density, because the outstanding list is read
 * and compared rather than typed into at speed.
 */
export const receiptNewSkin: PageSkin = {
  page: 'receipt-new',
  density: 'comfortable',
  surfaces: {
    'table-card': { padding: 'none', border: 'hairline', radius: 'lg' },
    panel: { background: 'surface', border: 'hairline', radius: 'lg', padding: 'md' },
    insight: { background: 'surface-2', border: 'none', radius: 'md', padding: 'sm' },
  },
};

/** Payments are the same task from the other side, so they look the same. */
export const paymentsSkin: PageSkin = { ...receiptsSkin, page: 'payments' };
export const paymentNewSkin: PageSkin = { ...receiptNewSkin, page: 'payment-new' };
