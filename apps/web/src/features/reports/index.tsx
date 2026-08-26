import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Reports } from './Reports.tsx';
import { reportsSkin } from './skin/reports.skin.ts';

export const register: FeatureRegistration = (r) => {
  r.routes({
    path: '/app/reports',
    page: 'reports',
    component: Reports,
    permission: 'report:read',
  });

  r.nav({
    id: 'reports',
    section: 'Insights',
    label: 'Reports',
    to: '/app/reports',
    icon: <Icons.reports size={14} />,
    kbd: 'G R',
    permission: 'report:read',
    order: 40,
  });

  r.commands({
    id: 'reports.open',
    label: 'Go to reports',
    kbd: 'G R',
    permission: 'report:read',
    run: (navigate) => navigate('/app/reports'),
  });

  r.skin(reportsSkin);
};
