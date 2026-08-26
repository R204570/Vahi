/**
 * The skin axis (technical_req.md §3.4).
 *
 * The requirement this exists for: *change the visuals of the containers on a
 * particular page without disturbing anything else.*
 *
 * Four layers, each independently editable, each overriding the one before:
 *
 *   1. primitive tokens   ui/tokens/primitives.css   raw values
 *   2. semantic tokens    ui/tokens/semantic.css     roles
 *   3. container recipes  ui/recipes/surface.ts      card · panel · kpi · …
 *   4. page skins         features/<page>/skin/…     this file's business
 *   5. tenant branding    company.branding           runtime, no rebuild
 *
 * A page skin is plain data. Restyling the Invoices page is an edit to
 * `invoices.skin.ts` and nothing else, and the resolver below is scoped to the
 * page's `data-page` attribute so a skin physically cannot leak onto another
 * route (TR-3.4.3).
 */

/** The container roles a feature may ask for. Adding one is a design decision. */
export const SURFACE_ROLES = [
  'page',
  'card',
  'panel',
  'kpi',
  'glance',
  'table-card',
  'insight',
  'rail',
  'toolbar',
  'field-group',
  'empty',
  'inline',
] as const;

export type SurfaceRole = (typeof SURFACE_ROLES)[number];

export type SurfaceBackground = 'surface' | 'surface-2' | 'bg' | 'sunken' | 'none';
export type SurfaceBorder = 'none' | 'hairline' | 'strong';
export type SurfaceRadius = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type SurfacePadding = 'none' | 'xs' | 'sm' | 'md' | 'lg';
export type SurfaceElevation = 0 | 1 | 2 | 3;
export type SurfaceDivider = 'none' | 'horizontal' | 'vertical';

/**
 * How one container looks. Every field is optional: a skin states only what it
 * changes, and everything else falls through to the global recipe.
 */
export interface SurfaceStyle {
  readonly background?: SurfaceBackground;
  readonly border?: SurfaceBorder;
  readonly radius?: SurfaceRadius;
  readonly padding?: SurfacePadding;
  readonly elevation?: SurfaceElevation;
  readonly divider?: SurfaceDivider;
}

export interface PageSkin {
  /** Matches the `data-page` attribute the route root sets. */
  readonly page: string;
  readonly density?: 'dense' | 'comfortable' | 'spacious';
  readonly surfaces?: Partial<Record<SurfaceRole, SurfaceStyle>>;
}

/**
 * Tenant branding (TR-3.4.8) — applied at runtime from stored configuration,
 * with no deploy and no rebuild. Narrower than a page skin on purpose: a
 * customer may set their accent and their logo, not redesign the product.
 */
export interface TenantBranding {
  readonly accent?: string;
  readonly logoUrl?: string;
  readonly radius?: SurfaceRadius;
  readonly density?: PageSkin['density'];
}

/**
 * Resolution order, highest precedence first (TR-3.4.2):
 *
 *     tenant branding → page skin → global recipe → semantic token default
 *
 * Only the first two are decided here; the recipe and the token default are
 * expressed as CSS, which is what lets a skin omit a field and inherit rather
 * than having to restate the whole style.
 */
export function resolveSurfaceStyle(
  role: SurfaceRole,
  skin: PageSkin | null,
  branding: TenantBranding | null,
): SurfaceStyle {
  const fromSkin = skin?.surfaces?.[role] ?? {};

  // Branding may only widen or tighten the corner radius. Letting a tenant
  // override padding or elevation would let them break their own layout, and
  // the support cost of that lands on us.
  const fromBranding: SurfaceStyle = branding?.radius ? { radius: branding.radius } : {};

  return { ...fromSkin, ...fromBranding };
}

/**
 * Turns a resolved style into `data-*` attributes.
 *
 * Attributes rather than inline styles, deliberately: inline styles would put
 * literal values into component files, which `no-raw-design-values` forbids and
 * which would put layer 3 back inside layer 4. The recipe CSS selects on these
 * attributes, so the values stay in the stylesheet where they belong.
 */
export function surfaceAttributes(
  role: SurfaceRole,
  style: SurfaceStyle,
): Record<string, string | undefined> {
  return {
    'data-surface': role,
    'data-bg': style.background,
    'data-border': style.border,
    'data-radius': style.radius,
    'data-padding': style.padding,
    'data-elevation': style.elevation === undefined ? undefined : String(style.elevation),
    'data-divider': style.divider,
  };
}

/** Registry of page skins, contributed by features at registration time. */
const skins = new Map<string, PageSkin>();

export function registerSkin(skin: PageSkin): void {
  if (skins.has(skin.page)) {
    throw new Error(
      `A skin is already registered for page "${skin.page}". ` +
        `Two skins for one page means neither is the source of truth.`,
    );
  }
  skins.set(skin.page, skin);
}

export function getSkin(page: string | null): PageSkin | null {
  return page ? (skins.get(page) ?? null) : null;
}

export function allSkins(): readonly PageSkin[] {
  return [...skins.values()];
}

/** Test seam for MOD-4: apply a synthetic skin, assert one page changed, undo. */
export function registerSkinTransient(skin: PageSkin): () => void {
  const previous = skins.get(skin.page);
  skins.set(skin.page, skin);
  return () => {
    if (previous) skins.set(skin.page, previous);
    else skins.delete(skin.page);
  };
}
