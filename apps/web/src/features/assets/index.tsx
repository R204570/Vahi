import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { AssetDetail } from './AssetDetail.tsx';
import { AssetEditor } from './AssetEditor.tsx';
import { AssetList } from './AssetList.tsx';
import { Depreciation } from './Depreciation.tsx';
import { assetDetailSkin, assetNewSkin, assetsSkin, depreciationSkin } from './skin/assets.skin.ts';

export const register: FeatureRegistration = (r) => {
  r.routes(
    { path: '/app/assets', page: 'assets', component: AssetList, permission: 'asset:read' },
    { path: '/app/assets/new', page: 'asset-new', component: AssetEditor, permission: 'asset:create' },
    { path: '/app/assets/depreciation', page: 'depreciation', component: Depreciation, permission: 'asset:read' },
    // After the literal paths, so they are not swallowed by the parameter.
    { path: '/app/assets/$id', page: 'asset-detail', component: AssetDetail, permission: 'asset:read' },
  );

  r.nav({
    id: 'assets',
    section: 'Books',
    label: 'Fixed assets',
    to: '/app/assets',
    icon: <Icons.asset size={14} />,
    permission: 'asset:read',
    order: 40,
  });

  r.commands(
    {
      id: 'assets.new',
      label: 'Add a fixed asset',
      hint: 'Laptops, vehicles, furniture, machines',
      permission: 'asset:create',
      run: (navigate) => navigate('/app/assets/new'),
    },
    {
      id: 'assets.depreciation',
      label: 'Depreciation',
      hint: 'Charge it to the books, and see the income-tax figure',
      permission: 'asset:read',
      run: (navigate) => navigate('/app/assets/depreciation'),
    },
  );

  r.skin(assetsSkin);
  r.skin(assetNewSkin);
  r.skin(assetDetailSkin);
  r.skin(depreciationSkin);
};
