import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { PartyList } from './PartyList.tsx';

/**
 * Parties registers no skin — it inherits the global recipes, which is the
 * normal case. A skin is for a page whose containers genuinely need to differ,
 * not something every feature is obliged to supply.
 */
export const register: FeatureRegistration = (r) => {
  r.routes({
    path: '/app/parties',
    page: 'parties',
    component: PartyList,
    permission: 'party:read',
  });

  r.nav({
    id: 'parties',
    section: 'Masters',
    label: 'Parties',
    to: '/app/parties',
    icon: <Icons.parties size={14} />,
    kbd: 'G P',
    permission: 'party:read',
    order: 20,
  });

  r.commands({
    id: 'parties.open',
    label: 'Go to parties',
    kbd: 'G P',
    permission: 'party:read',
    run: (navigate) => navigate('/app/parties'),
  });
};
