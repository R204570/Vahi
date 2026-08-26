import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { Settings } from './Settings.tsx';
import { settingsSkin } from './skin/settings.skin.ts';

export const register: FeatureRegistration = (r) => {
  r.routes({
    path: '/app/settings',
    page: 'settings',
    component: Settings,
    permission: 'company:read',
  });

  r.nav({
    id: 'settings',
    section: 'Setup',
    label: 'Settings',
    to: '/app/settings',
    icon: <Icons.settings size={14} />,
    kbd: 'G ,',
    permission: 'company:read',
    order: 90,
  });

  r.commands({
    id: 'settings.open',
    label: 'Go to settings',
    kbd: 'G ,',
    permission: 'company:read',
    run: (navigate) => navigate('/app/settings'),
  });

  r.skin(settingsSkin);
};
