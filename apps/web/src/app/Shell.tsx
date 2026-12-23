import { useRouterState } from '@tanstack/react-router';
import { Link } from '../ui/primitives/Link.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { navSections } from './registry.ts';
import { useSession } from './session.tsx';
import { Icons } from '../ui/primitives/Icon.tsx';
import { Surface } from '../ui/primitives/Surface.tsx';
import { IconButton } from '../ui/primitives/Button.tsx';
import { soften } from '../ui/soften.ts';
import styles from './Shell.module.css';

/**
 * The application frame: a dark navigation rail and a light workspace.
 *
 * The shell knows nothing about any feature. It renders whatever the registry
 * holds, which is what makes adding a feature a matter of one registration
 * rather than an edit here.
 */
export function Shell({ children }: { readonly children: ReactNode }) {
  const { context, company, can, signOut } = useSession();
  const sections = navSections();
  const drawer = useDrawer();

  return (
    <div className={styles.app} data-nav-open={drawer.open || undefined}>
      <Surface role="rail" as="nav" id="main-nav" className={styles.rail} aria-label="Main">
        <div className={styles.brand}>
          <span className={styles.mark}>Vahi</span>
          <span className={styles.dot} aria-hidden="true" />
          <span className={styles.tag}>Ledger OS</span>
          <button
            ref={drawer.closeButton}
            className={styles.railClose}
            onClick={drawer.close}
            aria-label="Close menu"
          >
            <Icons.close size={16} />
          </button>
        </div>

        <CompanySwitcher />

        <div className={styles.navScroll}>
          {sections.map(({ section, items }) => {
            const visible = items.filter((item) => !item.permission || can(item.permission));
            if (visible.length === 0) return null;

            return (
              <div key={section}>
                <div className={styles.section}>{section}</div>
                {visible.map((item) => (
                  <RailLink
                    key={item.id}
                    to={item.to}
                    icon={item.icon}
                    kbd={item.kbd}
                    onClick={drawer.close}
                  >
                    {item.label}
                  </RailLink>
                ))}
              </div>
            );
          })}
        </div>

        <div className={styles.foot}>
          <span className={styles.avatar} aria-hidden="true">
            {initials(context?.user.fullName ?? '')}
          </span>
          <div className={styles.identity}>
            <div className={styles.name}>{context?.user.fullName}</div>
            <div className={styles.org}>{company?.tradeName ?? context?.organizationName}</div>
          </div>
          <button className={styles.signOut} onClick={() => void signOut()} aria-label="Sign out">
            <Icons.logout size={14} />
          </button>
        </div>
      </Surface>

      {/* Tapping away closes it. Hidden from assistive technology because the
          labelled close button in the drawer does the same thing. */}
      <div className={styles.scrim} onClick={drawer.close} aria-hidden="true" />

      {/* `inert` while the drawer is open, so Tab cannot wander into a page
          that is covered. */}
      <div className={styles.work} inert={drawer.open}>
        <Topbar
          menuButton={
            <button
              ref={drawer.openButton}
              className={styles.menuButton}
              onClick={drawer.show}
              aria-expanded={drawer.open}
              aria-controls="main-nav"
              aria-label="Open menu"
            >
              <Icons.menu size={18} />
            </button>
          }
        />
        <main className={styles.main}>{children}</main>
      </div>
    </div>
  );
}

/**
 * The rail as a drawer, below the breakpoint in Shell.module.css. Above it the
 * rail is always on screen and none of this has any visible effect.
 */
function useDrawer() {
  const [open, setOpen] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  // The browser's Back button changes the page without touching a link here.
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    // Focus follows the drawer in and back out. Only on a real change, so
    // loading a page never steals focus for a button nobody pressed.
    if (open !== wasOpen.current) {
      (open ? closeButton : openButton).current?.focus({ preventScroll: true });
      wasOpen.current = open;
    }
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    // Turning a tablet sideways brings the rail back; without this the page
    // beside it would stay inert.
    const wide = window.matchMedia('(min-width: 901px)');
    const onWide = () => setOpen(false);

    document.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    return () => {
      document.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
    };
  }, [open]);

  return {
    open,
    openButton,
    closeButton,
    show: () => setOpen(true),
    close: () => setOpen(false),
  };
}

function RailLink({
  to,
  icon,
  kbd,
  onClick,
  children,
}: {
  readonly to: string;
  readonly icon: ReactNode;
  readonly kbd?: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className={styles.item}
      // TanStack marks the active route for us. Not exact, so a detail route keeps
      // its section highlighted — except where another section lives underneath,
      // or `/app` would light up the dashboard on every page.
      activeProps={{ 'data-active': 'true' }}
      activeOptions={{ exact: hasSectionBelow(to) }}
    >
      <span className={styles.ico}>{icon}</span>
      <span className={styles.itemLabel}>{children}</span>
      {kbd && (
        <kbd className={styles.kbd} aria-hidden="true">
          {kbd}
        </kbd>
      )}
    </Link>
  );
}

function hasSectionBelow(to: string): boolean {
  return navSections().some((s) => s.items.some((item) => item.to.startsWith(`${to}/`)));
}

function CompanySwitcher() {
  const { context, company, switchCompany } = useSession();
  const [open, setOpen] = useState(false);
  const companies = context?.companies ?? [];

  if (companies.length === 0) return null;

  return (
    <div className={styles.switcher}>
      <button
        className={styles.switcherButton}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        // Only one set of books: nothing to switch between, so the control is
        // shown for orientation and not offered as a choice.
        disabled={companies.length === 1}
      >
        <span className={styles.switcherName}>
          {company?.tradeName ?? company?.legalName ?? 'Choose a company'}
        </span>
        {company?.primaryGstin && <span className={styles.gstin}>{company.primaryGstin}</span>}
        {companies.length > 1 && <Icons.chevronDown size={12} />}
      </button>

      {open && companies.length > 1 && (
        <ul className={styles.switcherList} role="listbox">
          {companies.map((c) => (
            <li key={c.id}>
              <button
                role="option"
                aria-selected={c.id === context?.activeCompanyId}
                className={styles.switcherOption}
                onClick={() => {
                  setOpen(false);
                  void switchCompany(c.id);
                }}
              >
                <span>{c.tradeName ?? c.legalName}</span>
                {c.id === context?.activeCompanyId && <Icons.check size={12} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Topbar({ menuButton }: { readonly menuButton: ReactNode }) {
  const { location } = useRouterState();
  const [theme, setTheme] = useTheme();

  // A record's id means nothing to a reader; the page's own title names it.
  const crumbs = location.pathname
    .split('/')
    .filter(Boolean)
    .map((part) => (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(part) ? 'details' : part));
  // On a phone the trail does not fit, and "app / invoices / 0197…" would not
  // help if it did. The section you are in is what the menu button hides.
  const place = navSections()
    .flatMap((s) => s.items)
    .filter((item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0]?.label;

  return (
    <header className={styles.topbar}>
      {menuButton}
      <span className={styles.place}>{place ?? 'Vahi'}</span>

      <nav className={styles.crumbs} aria-label="Breadcrumb">
        <span>Vahi</span>
        {crumbs.map((crumb, index) => (
          <span key={crumb}>
            <span className={styles.sep} aria-hidden="true">
              /
            </span>
            <span className={index === crumbs.length - 1 ? styles.here : undefined}>{crumb}</span>
          </span>
        ))}
      </nav>

      <button className={styles.search} type="button">
        <Icons.search size={13} />
        <span>Search invoices, parties, accounts…</span>
        <kbd className={styles.searchKbd}>⌘K</kbd>
      </button>

      <div className={styles.spacer} />

      <IconButton
        label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        icon={theme === 'dark' ? <Icons.sun size={14} /> : <Icons.moon size={14} />}
        onClick={() => soften(() => setTheme(theme === 'dark' ? 'light' : 'dark'))}
      />
    </header>
  );
}

type Theme = 'light' | 'dark';

/**
 * Theme lives on `<html>` as a data attribute, matching the prototype and
 * letting the token layer do all the work. Persisted per browser: a preference
 * is a property of where you are sitting, not of your account.
 */
function useTheme(): [Theme, (next: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      const stored = localStorage.getItem('vahi.theme');
      if (stored === 'light' || stored === 'dark') return stored;
    } catch {
      /* private browsing, or storage disabled */
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('vahi.theme', theme);
    } catch {
      /* nothing to do; the attribute is already applied */
    }
  }, [theme]);

  return [theme, setThemeState];
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}
