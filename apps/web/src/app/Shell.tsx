import { useRouterState } from '@tanstack/react-router';
import { Link } from '../ui/primitives/Link.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { navSections } from './registry.ts';
import { useSession } from './session.tsx';
import { Icons } from '../ui/primitives/Icon.tsx';
import { Surface } from '../ui/primitives/Surface.tsx';
import { IconButton } from '../ui/primitives/Button.tsx';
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

  return (
    <div className={styles.app}>
      <Surface role="rail" as="nav" aria-label="Main">
        <div className={styles.brand}>
          <span className={styles.mark}>Vahi</span>
          <span className={styles.dot} aria-hidden="true" />
          <span className={styles.tag}>Ledger OS</span>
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
                  <RailLink key={item.id} to={item.to} icon={item.icon} kbd={item.kbd}>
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

      <div className={styles.work}>
        <Topbar />
        <main className={styles.main}>{children}</main>
      </div>
    </div>
  );
}

function RailLink({
  to,
  icon,
  kbd,
  children,
}: {
  readonly to: string;
  readonly icon: ReactNode;
  readonly kbd?: string;
  readonly children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={styles.item}
      // TanStack marks the active route for us; `exact: false` so a detail
      // route keeps its section highlighted rather than orphaning the user.
      activeProps={{ 'data-active': 'true' }}
      activeOptions={{ exact: false }}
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

function Topbar() {
  const { location } = useRouterState();
  const [theme, setTheme] = useTheme();

  const crumbs = location.pathname.split('/').filter(Boolean);

  return (
    <header className={styles.topbar}>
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
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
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
