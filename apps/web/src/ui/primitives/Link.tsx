import { Link as RouterLink } from '@tanstack/react-router';
import type { ReactNode } from 'react';

/**
 * `Link`, retyped to accept a plain string path.
 *
 * TanStack derives the type of `to` from the route tree, which normally gives
 * excellent autocomplete and compile-time checking of every href. Vahi's route
 * tree is assembled at start-up from the feature registry (TR-3.3.3), so at
 * type-check time it contains no literal paths and `to` narrows to `'/'`.
 *
 * The trade is deliberate: registry-driven features, which the specification
 * requires, cost us typed route paths, which it does not. Rather than scatter a
 * cast across every navigation in the app — where each one would look like an
 * oversight and would quietly survive a genuine typo — the cast lives here,
 * once, with this explanation attached.
 *
 * The safety net is elsewhere: an unknown path renders the NotFound route
 * rather than a blank screen, and the smoke test walks the real navigation.
 *
 * If the route set ever becomes static, delete this file and import `Link` from
 * the router directly — every call site is already written against this shape.
 */
export interface LinkProps {
  readonly to: string;
  readonly search?: Record<string, string>;
  readonly children?: ReactNode;
  readonly className?: string;
  readonly onClick?: () => void;
  readonly activeProps?: Record<string, unknown>;
  readonly activeOptions?: { exact?: boolean };
  readonly 'aria-label'?: string;
  readonly target?: string;
  readonly rel?: string;
}

export const Link = RouterLink as unknown as (props: LinkProps) => React.ReactElement;
