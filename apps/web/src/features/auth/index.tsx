import type { FeatureRegistration } from '../../app/registry.ts';
import { ForgotPassword } from './ForgotPassword.tsx';
import { ResetPassword } from './ResetPassword.tsx';
import { SignIn } from './SignIn.tsx';
import { SignUp } from './SignUp.tsx';

/**
 * Authentication contributes routes and nothing else — no nav entry, no widget,
 * no skin. Every one is `bare`: rendered outside the app shell, because there is
 * no company to switch and no navigation to offer until someone is signed in.
 */
export const register: FeatureRegistration = (r) => {
  r.routes(
    { path: '/sign-in', page: 'sign-in', component: SignIn, bare: true },
    { path: '/sign-up', page: 'sign-up', component: SignUp, bare: true },
    { path: '/forgot-password', page: 'forgot-password', component: ForgotPassword, bare: true },
    { path: '/reset-password', page: 'reset-password', component: ResetPassword, bare: true },
  );
};
