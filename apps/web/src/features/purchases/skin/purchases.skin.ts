import type { PageSkin } from '../../../ui/skins/skin.ts';

/**
 * Purchases look deliberately like invoices.
 *
 * The same dense grid and the same borderless table card, because they are the
 * same task performed from the other side of the transaction — and someone who
 * has learned to enter an invoice should not have to learn a second layout to
 * enter a bill.
 */
export const purchasesSkin: PageSkin = {
  page: 'purchases',
  density: 'dense',
  surfaces: {
    'table-card': { border: 'none', radius: 'lg', elevation: 2 },
    toolbar: { background: 'surface-2', divider: 'horizontal' },
  },
};

export const purchaseNewSkin: PageSkin = {
  page: 'purchase-new',
  density: 'dense',
  surfaces: {
    'table-card': { padding: 'none', border: 'hairline', radius: 'lg' },
    panel: { background: 'surface', border: 'hairline', radius: 'lg', padding: 'md' },
    insight: { background: 'surface-2', border: 'none', radius: 'md', padding: 'sm' },
  },
};
