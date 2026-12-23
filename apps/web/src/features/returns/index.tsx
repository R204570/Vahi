import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { GstReturns } from './GstReturns.tsx';
import { returnsSkin } from './skin/returns.skin.ts';

export const register: FeatureRegistration = (r) => {
  r.routes({ path: '/app/returns', page: 'returns', component: GstReturns, permission: 'return:read' });

  r.nav({
    id: 'returns',
    section: 'Books',
    label: 'GST returns',
    to: '/app/returns',
    icon: <Icons.returns size={14} />,
    permission: 'return:read',
    order: 45,
  });

  r.commands({
    id: 'returns.gst',
    label: 'GST returns',
    hint: 'GSTR-1 and GSTR-3B, worked out from your books',
    permission: 'return:read',
    run: (navigate) => navigate('/app/returns'),
  });

  r.skin(returnsSkin);
};
