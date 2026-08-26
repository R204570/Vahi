import type { PageSkin } from '../../../ui/skins/skin.ts';

/**
 * Settings is read and considered, not scanned at speed. Comfortable density
 * and calm, bordered panels — the opposite of the invoice grid, from the same
 * primitives and four lines of data.
 */
export const settingsSkin: PageSkin = {
  page: 'settings',
  density: 'comfortable',
  surfaces: {
    panel: { background: 'surface', border: 'hairline', radius: 'lg', padding: 'lg' },
  },
};
