import type { PageSkin } from '../../../ui/skins/skin.ts';

/**
 * The invoice editor's visual contract (TR-3.4.3).
 *
 * Separate from `invoices.skin.ts` because the two pages want opposite things
 * from the same roles. The list is something you scan: bordered rows, a lifted
 * card. The editor is something you type into: the line grid should read as a
 * sheet, so its container adds no padding of its own and the input cells run to
 * the edge.
 *
 * That both are expressed as data in two small files — rather than as
 * conditionals inside a shared component — is the whole point of the axis.
 */
export const invoiceNewSkin: PageSkin = {
  page: 'invoice-new',

  // Entry is the task. Dense rows mean more lines visible without scrolling.
  density: 'dense',

  surfaces: {
    /** The line grid supplies its own spacing; the container must not add more. */
    'table-card': {
      padding: 'none',
      border: 'hairline',
      radius: 'lg',
    },

    /** The header block sits quietly above the work. */
    panel: {
      background: 'surface',
      border: 'hairline',
      radius: 'lg',
      padding: 'md',
    },

    /** Problems and server errors are advisory, not part of the document. */
    insight: {
      background: 'surface-2',
      border: 'none',
      radius: 'md',
      padding: 'sm',
    },
  },
};
