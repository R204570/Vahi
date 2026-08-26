import type { PageSkin } from '../../../ui/skins/skin.ts';

/**
 * Reports read like a printed statement, not like a dashboard.
 *
 * Comfortable density on purpose, against the app default: a trial balance is
 * something a CA reads down a column of, often on paper, and the extra row
 * height is what makes that possible. That the same table primitive produces
 * both this and the dense invoice grid — from data in two small files — is the
 * skin axis doing its job.
 */
export const reportsSkin: PageSkin = {
  page: 'reports',
  density: 'comfortable',
  surfaces: {
    'table-card': { border: 'hairline', radius: 'lg', elevation: 0 },
    toolbar: { background: 'surface', divider: 'horizontal' },
  },
};
