import type { FeatureRegistration } from '../../app/registry.ts';
import { Onboarding } from './Onboarding.tsx';

/**
 * Onboarding contributes one route and no navigation: it is somewhere you pass
 * through once, not somewhere you go back to. It renders bare, because the app
 * shell's company switcher has nothing to switch between yet.
 *
 * It is not public — you must be signed in. Registration lands here.
 */
export const register: FeatureRegistration = (r) => {
  r.routes({ path: '/onboarding', page: 'onboarding', component: Onboarding, bare: true });
};
