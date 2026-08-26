import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { PurchaseEditor } from './PurchaseEditor.tsx';
import { PurchaseList } from './PurchaseList.tsx';
import { purchaseNewSkin, purchasesSkin } from './skin/purchases.skin.ts';

export const register: FeatureRegistration = (r) => {
  r.routes(
    {
      path: '/app/purchases',
      page: 'purchases',
      component: PurchaseList,
      permission: 'purchase:read',
    },
    {
      path: '/app/purchases/new',
      page: 'purchase-new',
      component: PurchaseEditor,
      permission: 'purchase:create',
    },
  );

  r.nav({
    id: 'purchases',
    section: 'Billing',
    label: 'Purchases',
    to: '/app/purchases',
    icon: <Icons.purchase size={14} />,
    kbd: 'G P',
    permission: 'purchase:read',
    order: 20,
  });

  r.commands(
    {
      id: 'purchases.open',
      label: 'Go to purchases',
      kbd: 'G P',
      permission: 'purchase:read',
      run: (navigate) => navigate('/app/purchases'),
    },
    {
      id: 'purchases.new',
      label: 'Record a bill',
      hint: 'Enter a supplier bill and claim its input credit',
      permission: 'purchase:create',
      run: (navigate) => navigate('/app/purchases/new'),
    },
  );

  r.skin(purchasesSkin);
  r.skin(purchaseNewSkin);
};
