import type { PageSkin } from '../../../ui/skins/skin.ts';

/**
 * The Dashboard's visual contract (TR-3.4.3).
 *
 * Deliberately different from Invoices, which is the point of the axis: the
 * dashboard is something you glance at, so its containers are quieter and more
 * spacious. Changing that is an edit to this file and to nothing else.
 */
export const dashboardSkin: PageSkin = {
  page: 'dashboard',

  // You read this standing up with a coffee, not while reconciling.
  density: 'comfortable',

  surfaces: {
    /**
     * The KPI strip reads as one object with internal divisions rather than
     * four separate cards — four cards would set up a comparison between
     * figures that are not comparable.
     */
    glance: {
      border: 'hairline',
      radius: 'lg',
      elevation: 1,
    },

    /** An observation, not a control. It should not compete with the figures. */
    insight: {
      background: 'surface-2',
      border: 'none',
      radius: 'md',
      padding: 'md',
    },
  },
};
