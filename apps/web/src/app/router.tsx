import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { allRoutes } from './registry.ts';
import { Shell } from './Shell.tsx';
import { SessionProvider, useSession } from './session.tsx';
import { PageSkinProvider } from '../ui/primitives/Surface.tsx';
import { Surface } from '../ui/primitives/Surface.tsx';
import { Button } from '../ui/primitives/Button.tsx';
import { queryClient } from '../lib/query.ts';
import { api } from '../lib/api.ts';
import { settleScroll } from '../ui/smooth-scroll.ts';

/**
 * The route tree is built from the registry, not written out here.
 *
 * That is the point of TR-3.3.3: the shell has no list of features to keep in
 * sync. Adding a feature to `features.ts` adds its routes; removing it removes
 * them, along with its nav entry, its widget and its skin.
 */

const rootRoute = createRootRoute({
  component: () => (
    <SessionProvider>
      <Outlet />
    </SessionProvider>
  ),
  notFoundComponent: NotFound,
});

/** Routes rendered without the shell: sign-in, registration, onboarding. */
const bareLayout = createRoute({
  getParentRoute: () => rootRoute,
  id: 'bare',
  component: Outlet,
});

/** Everything behind authentication. */
const appLayout = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async ({ location }) => {
    /**
     * One authenticated call decides. Doing it here rather than in each route
     * means a new feature is protected by existing, not by remembering to add
     * a guard — the same fail-closed reasoning as TR-5.10 on the server.
     */
    try {
      await queryClient.ensureQueryData({
        queryKey: ['auth', 'context'],
        queryFn: () => api.get('/auth/context'),
      });
    } catch {
      /**
       * `href` rather than `to`: the route tree is assembled from the registry
       * at start-up, so TanStack has no literal paths to type against and `to`
       * would need a cast that claims knowledge we do not have. `href` is the
       * supported untyped form and says what is actually true here.
       *
       * Where they were headed is kept in sessionStorage rather than in the
       * query string — it survives the redirect and stays out of the URL and
       * out of server access logs.
       */
      try {
        sessionStorage.setItem('vahi.after-sign-in', location.pathname);
      } catch {
        /* private browsing; they land on the dashboard instead */
      }
      throw redirect({ href: '/sign-in' });
    }
  },
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
});

const registered = allRoutes();

const bareRoutes = registered
  .filter((entry) => entry.bare)
  .map((entry) =>
    createRoute({
      getParentRoute: () => bareLayout,
      path: entry.path,
      component: () => (
        <PageSkinProvider page={entry.page}>
          <entry.component />
        </PageSkinProvider>
      ),
    }),
  );

const appRoutes = registered
  .filter((entry) => !entry.bare)
  .map((entry) =>
    createRoute({
      getParentRoute: () => appLayout,
      path: entry.path,
      component: () => (
        <PageSkinProvider page={entry.page}>
          <PermissionGate permission={entry.permission}>
            <entry.component />
          </PermissionGate>
        </PageSkinProvider>
      ),
    }),
  );

const routeTree = rootRoute.addChildren([
  bareLayout.addChildren(bareRoutes),
  appLayout.addChildren(appRoutes),
]);

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  // The query cache already holds the data; the router does not need to as well.
  defaultPreloadStaleTime: 0,
  // A new page starts at its top, and Back returns to where you were reading.
  scrollRestoration: true,
  // Pages crossfade (recipes/motion.css). Only when the path changes: a search
  // parameter updating under the same page is not a change of place.
  defaultViewTransition: {
    types: ({ pathChanged }) => (pathChanged ? ['page'] : false),
  },
  defaultNotFoundComponent: NotFound,
});

// A glide begun on the page being left must not carry into the next one.
router.subscribe('onBeforeLoad', settleScroll);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

/**
 * Hides a route the principal may not use, and says so rather than showing an
 * empty screen. The server refuses regardless — this exists so the refusal is
 * legible instead of arriving as a 403 in the console.
 */
function PermissionGate({
  permission,
  children,
}: {
  readonly permission?: string;
  readonly children: React.ReactNode;
}) {
  const { can, status } = useSession();

  if (!permission || status === 'loading') return <>{children}</>;
  if (can(permission)) return <>{children}</>;

  return (
    <Surface role="page">
      <Surface role="empty">
        <h1>You do not have access to this</h1>
        <p>
          Ask an owner or an administrator of this organisation to grant you the{' '}
          <code>{permission}</code> permission.
        </p>
      </Surface>
    </Surface>
  );
}

function NotFound() {
  return (
    <Surface role="page">
      <Surface role="empty">
        <h1>That page does not exist</h1>
        <p>The link may be out of date, or the feature may not be enabled for this deployment.</p>
        <Button variant="primary" onClick={() => router.navigate({ to: '/' })}>
          Back to the dashboard
        </Button>
      </Surface>
    </Surface>
  );
}
