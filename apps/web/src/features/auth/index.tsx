import type { FeatureRegistration } from '../../app/registry.ts';
import { SignIn } from './SignIn.tsx';

/**
 * Authentication contributes routes and nothing else — no nav entry, no widget,
 * no skin. `bare: true` renders it outside the app shell: there is no company
 * to switch and no navigation to offer until someone is signed in.
 */
export const register: FeatureRegistration = (r) => {
  r.routes({ path: '/sign-in', page: 'sign-in', component: SignIn, bare: true });
};
