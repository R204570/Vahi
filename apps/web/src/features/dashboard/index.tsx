import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Dashboard } from './Dashboard.tsx';
import { dashboardSkin } from './skin/dashboard.skin.ts';

export const register: FeatureRegistration = (r) => {
  r.routes({
    path: '/app',
    page: 'dashboard',
    component: Dashboard,
    permission: 'company:read',
  });

  r.nav({
    id: 'dashboard',
    section: 'Overview',
    label: 'Dashboard',
    to: '/app',
    icon: <Icons.dashboard size={14} />,
    kbd: 'G D',
    permission: 'company:read',
    order: 0,
  });

  r.commands({
    id: 'dashboard.open',
    label: 'Go to dashboard',
    kbd: 'G D',
    run: (navigate) => navigate('/app'),
  });

  r.skin(dashboardSkin);
};
