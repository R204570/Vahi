import type { ComponentType, ReactNode } from 'react';
import { registerSkin, type PageSkin } from '../ui/skins/skin.ts';

/**
 * Feature registration (technical_req.md §3.3.3, Architecture §8.6).
 *
 * A feature exports one `register()` function and contributes everything it has
 * through it — routes, navigation, dashboard widgets, command-palette entries,
 * its page skin. Removing the import from `features.ts` removes the feature
 * *completely*: its routes stop existing, its nav entry disappears, its widget
 * leaves the dashboard, and its skin unregisters.
 *
 * The shell reads these registries and knows nothing about any particular
 * feature, which is what lets a feature be added without editing the shell.
 */

export interface NavEntry {
  readonly id: string;
  readonly section: string;
  readonly label: string;
  readonly to: string;
  readonly icon: ReactNode;
  /** Shown in the rail and bound in the command palette. */
  readonly kbd?: string;
  /** Hidden when the principal lacks it. Courtesy, not security. */
  readonly permission?: string;
  readonly order?: number;
}

export interface WidgetEntry {
  readonly id: string;
  readonly size: 'third' | 'half' | 'full';
  readonly permission?: string;
  readonly component: ComponentType;
  readonly order?: number;
}

export interface CommandEntry {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly permission?: string;
  readonly kbd?: string;
  readonly run: (navigate: (to: string) => void) => void;
}

export interface RouteEntry {
  readonly path: string;
  /** Matches the skin's `page`, and becomes `data-page` on the route root. */
  readonly page: string;
  readonly component: ComponentType;
  readonly permission?: string;
  /** Rendered without the app shell — sign-in, onboarding. */
  readonly bare?: boolean;
}

export interface FeatureRegistrar {
  routes(...entries: RouteEntry[]): void;
  nav(...entries: NavEntry[]): void;
  widget(...entries: WidgetEntry[]): void;
  commands(...entries: CommandEntry[]): void;
  skin(skin: PageSkin): void;
}

export type FeatureRegistration = (r: FeatureRegistrar) => void;

const routes: RouteEntry[] = [];
const navEntries: NavEntry[] = [];
const widgets: WidgetEntry[] = [];
const commands: CommandEntry[] = [];

let frozen = false;

const registrar: FeatureRegistrar = {
  routes(...entries) {
    assertOpen();
    for (const entry of entries) {
      if (routes.some((r) => r.path === entry.path)) {
        throw new Error(`Route "${entry.path}" is already registered.`);
      }
      routes.push(entry);
    }
  },
  nav(...entries) {
    assertOpen();
    navEntries.push(...entries);
  },
  widget(...entries) {
    assertOpen();
    widgets.push(...entries);
  },
  commands(...entries) {
    assertOpen();
    commands.push(...entries);
  },
  skin(skin) {
    assertOpen();
    registerSkin(skin);
  },
};

function assertOpen(): void {
  if (frozen) {
    throw new Error(
      'Features register at start-up, not at render time. A registry that ' +
        'changes while the app is running produces behaviour nobody can reproduce.',
    );
  }
}

export function registerFeatures(features: readonly FeatureRegistration[]): void {
  for (const register of features) register(registrar);
  frozen = true;
}

export function allRoutes(): readonly RouteEntry[] {
  return routes;
}

/** Grouped for the rail, in declared section order then explicit order. */
export function navSections(): ReadonlyArray<{ section: string; items: readonly NavEntry[] }> {
  const order: string[] = [];
  const grouped = new Map<string, NavEntry[]>();

  for (const entry of navEntries) {
    if (!grouped.has(entry.section)) {
      grouped.set(entry.section, []);
      order.push(entry.section);
    }
    grouped.get(entry.section)!.push(entry);
  }

  return order.map((section) => ({
    section,
    items: [...grouped.get(section)!].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  }));
}

export function allWidgets(): readonly WidgetEntry[] {
  return [...widgets].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export function allCommands(): readonly CommandEntry[] {
  return commands;
}
