import type { PageSkin } from '../../../ui/skins/skin.ts';

/** The register is scanned like any other list. */
export const assetsSkin: PageSkin = {
  page: 'assets',
  density: 'dense',
  surfaces: { 'table-card': { border: 'none', radius: 'lg', elevation: 2 } },
};

/** Forms and figures that are read and decided on, not typed at speed. */
const considered: PageSkin = {
  page: 'asset-new',
  density: 'comfortable',
  surfaces: {
    'table-card': { padding: 'none', border: 'hairline', radius: 'lg' },
    panel: { background: 'surface', border: 'hairline', radius: 'lg', padding: 'md' },
    insight: { background: 'surface-2', border: 'none', radius: 'md', padding: 'sm' },
  },
};

export const assetNewSkin = considered;
export const assetDetailSkin: PageSkin = { ...considered, page: 'asset-detail' };
export const depreciationSkin: PageSkin = { ...considered, page: 'depreciation' };
