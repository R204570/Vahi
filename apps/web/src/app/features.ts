import type { FeatureRegistration } from './registry.ts';
import { register as assets } from '../features/assets/index.tsx';
import { register as auth } from '../features/auth/index.tsx';
import { register as site } from '../features/site/index.tsx';
import { register as dashboard } from '../features/dashboard/index.tsx';
import { register as invoices } from '../features/invoices/index.tsx';
import { register as onboarding } from '../features/onboarding/index.tsx';
import { register as parties } from '../features/parties/index.tsx';
import { register as purchases } from '../features/purchases/index.tsx';
import { register as receipts } from '../features/receipts/index.tsx';
import { register as reports } from '../features/reports/index.tsx';
import { register as returns } from '../features/returns/index.tsx';
import { register as settings } from '../features/settings/index.tsx';

/**
 * The only place features are wired (TR-3.3.3, Architecture §8.6).
 *
 * Deleting a line here removes that feature entirely — its routes stop
 * existing, its navigation entry disappears, its dashboard widget leaves, its
 * command-palette entries unbind and its skin unregisters. Nothing else in the
 * application mentions any of them by name.
 *
 * That is the frontend counterpart of TR-3.1.5 on the server, and it is what
 * makes "disable a module and the app still boots" testable rather than hoped.
 */
export const features: readonly FeatureRegistration[] = [
  // Public: the marketing site owns '/', and authentication sits beside it.
  site,
  auth,
  // Behind the sign-in guard.
  onboarding,
  dashboard,
  invoices,
  parties,
  purchases,
  receipts,
  assets,
  returns,
  reports,
  settings,
];
