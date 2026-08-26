import type { PageSkin } from '../../../ui/skins/skin.ts';

/**
 * The visual contract for the Invoices page (TR-3.4.3).
 *
 * **Restyling this page happens here and nowhere else.** No component file
 * changes, no CSS is edited, and nothing on any other page moves — the resolver
 * scopes these overrides to `data-page="invoices"`.
 *
 * It is plain data on purpose. A designer can change how this page's containers
 * look without reading a line of React, and the diff is legible in review.
 */
export const invoicesSkin: PageSkin = {
  page: 'invoices',

  // A working list. Someone reconciling three hundred lines wants rows, not air.
  density: 'dense',

  surfaces: {
    /**
     * The table is the page, so its container gets out of the way: no border,
     * a soft shadow to lift it off the ground instead. A border here would draw
     * a box around something that already fills the view.
     */
    'table-card': {
      border: 'none',
      radius: 'lg',
      elevation: 2,
    },

    /** The filter bar reads as part of the table, not as a separate object. */
    toolbar: {
      background: 'surface',
    },
  },
};
