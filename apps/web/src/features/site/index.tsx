import type { FeatureRegistration } from '../../app/registry.ts';
import { Home } from './Home.tsx';
import { Pricing } from './Pricing.tsx';
import { Product } from './Product.tsx';
import { Security } from './Security.tsx';

/**
 * The public site (PRD §6.1).
 *
 * `public: true` means these render outside the app shell *and* outside the
 * authentication guard — they are what an anonymous visitor sees, and they must
 * not redirect to sign-in.
 */
export const register: FeatureRegistration = (r) => {
  r.routes(
    { path: '/', page: 'site-home', component: Home, bare: true },
    { path: '/product', page: 'site-product', component: Product, bare: true },
    { path: '/pricing', page: 'site-pricing', component: Pricing, bare: true },
    { path: '/security', page: 'site-security', component: Security, bare: true },
  );
};
