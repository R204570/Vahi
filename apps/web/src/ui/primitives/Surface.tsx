import { createContext, forwardRef, useContext, type ElementType, type ReactNode } from 'react';
import {
  getSkin,
  resolveSurfaceStyle,
  surfaceAttributes,
  type PageSkin,
  type SurfaceRole,
  type SurfaceStyle,
  type TenantBranding,
} from '../skins/skin.ts';

/**
 * The only component allowed to emit container styling (TR-3.4.1).
 *
 * Everything that draws a box — a card, the KPI strip, a table shell, the
 * navigation rail — goes through here with a declared semantic role. A feature
 * never writes `border: 1px solid …`, so restyling a page never means hunting
 * through its components: it means editing that page's skin file.
 *
 * The lint rule `no-raw-design-values` is what keeps this true over time. A
 * guarantee that depends on everyone remembering is not a guarantee.
 */

interface PageContextValue {
  readonly page: string | null;
  readonly branding: TenantBranding | null;
}

const PageContext = createContext<PageContextValue>({ page: null, branding: null });

export function PageSkinProvider({
  page,
  branding = null,
  children,
}: {
  page: string;
  branding?: TenantBranding | null;
  children: ReactNode;
}) {
  const skin = getSkin(page);

  return (
    <PageContext.Provider value={{ page, branding }}>
      {/*
        `data-page` is what scopes a skin. Resolution reads the page from this
        context, so a Surface rendered inside one route can never pick up
        another route's overrides — the leak is structurally impossible rather
        than merely discouraged.
      */}
      <div
        data-page={page}
        data-density={branding?.density ?? skin?.density ?? undefined}
        style={{ display: 'contents' }}
      >
        {children}
      </div>
    </PageContext.Provider>
  );
}

export function usePageSkin(): PageSkin | null {
  const { page } = useContext(PageContext);
  return getSkin(page);
}

export function useTenantBranding(): TenantBranding | null {
  return useContext(PageContext).branding;
}

export interface SurfaceProps {
  readonly role: SurfaceRole;
  /** Renders as this element. A card that is really a list should be a `<ul>`. */
  readonly as?: ElementType;
  /**
   * One-off override, expressed as skin data rather than as CSS.
   *
   * Named `override` and not `style` on purpose: it takes a SurfaceStyle, not a
   * React CSSProperties, and calling it `style` both misled readers and made
   * `no-raw-design-values` fire on legitimate skin data — a rule that cries
   * wolf is a rule people learn to silence.
   *
   * Use sparingly. A value repeated three times on one page belongs in that
   * page's skin file; one repeated across pages belongs in a recipe.
   */
  readonly override?: SurfaceStyle;
  readonly className?: string;
  readonly children?: ReactNode;
  readonly id?: string;
  readonly onClick?: () => void;
  readonly 'aria-label'?: string;
  readonly 'aria-labelledby'?: string;
  readonly role_?: string;
}

export const Surface = forwardRef<HTMLElement, SurfaceProps>(function Surface(
  { role, as: Element = 'div', override, className, children, role_, ...rest },
  ref,
) {
  const skin = usePageSkin();
  const branding = useTenantBranding();

  // tenant branding → page skin → global recipe → semantic default (TR-3.4.2).
  // The last two are CSS, which is why an unspecified field inherits instead of
  // being overwritten with a default here.
  const resolved = { ...resolveSurfaceStyle(role, skin, branding), ...override };

  return (
    <Element
      ref={ref}
      className={className}
      role={role_}
      {...surfaceAttributes(role, resolved)}
      {...rest}
    >
      {children}
    </Element>
  );
});
