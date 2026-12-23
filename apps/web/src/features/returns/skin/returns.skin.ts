import type { PageSkin } from '../../../ui/skins/skin.ts';

/** Read beside the portal and copied across, so it is roomy and quiet. */
export const returnsSkin: PageSkin = {
  page: 'returns',
  density: 'comfortable',
  surfaces: {
    'table-card': { padding: 'none', border: 'hairline', radius: 'lg' },
    panel: { background: 'surface', border: 'hairline', radius: 'lg', padding: 'md' },
  },
};
