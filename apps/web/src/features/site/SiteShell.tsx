import { Link } from '../../ui/primitives/Link.tsx';
import { useState, type ReactNode } from 'react';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import styles from './SiteShell.module.css';

/**
 * The public site's frame: a sticky nav with the sign-in and sign-up actions,
 * and a footer.
 *
 * `data-context="site"` is what switches the palette. Everything inside renders
 * through the same Surface, Button and Field primitives the application uses —
 * only layer 2 of the token stack has been redefined. That is the whole reason
 * for having the layers.
 */

const NAV = [
  { to: '/product', label: 'Product' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/security', label: 'Security' },
] as const;

export function SiteShell({ children }: { readonly children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div data-context="site" className={styles.site}>
      {/* Keyboard users should not have to tab through the whole nav to reach
          the page — the first stop is a link past it. */}
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>

      <header className={styles.nav}>
        <div className={styles.navInner}>
          <Link to="/" className={styles.brand} aria-label="Vahi home">
            <span className={styles.mark}>Vahi</span>
            <span className={styles.tag}>Ledger OS</span>
          </Link>

          <nav className={styles.links} aria-label="Product">
            {NAV.map((item) => (
              <Link key={item.to} to={item.to} activeProps={{ 'data-active': 'true' }}>
                {item.label}
              </Link>
            ))}
          </nav>

          <div className={styles.cta}>
            <Link to="/sign-in" className={styles.signIn}>
              Log in
            </Link>
            <Link to="/sign-up">
              <Button variant="primary" size="sm">
                Start free
              </Button>
            </Link>
          </div>

          <button
            className={styles.menuToggle}
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          >
            {menuOpen ? <Icons.close size={16} /> : <MenuIcon />}
          </button>
        </div>

        {menuOpen && (
          <nav className={styles.mobileMenu} aria-label="Product">
            {NAV.map((item) => (
              <Link key={item.to} to={item.to} onClick={() => setMenuOpen(false)}>
                {item.label}
              </Link>
            ))}
            <Link to="/sign-in" onClick={() => setMenuOpen(false)}>
              Log in
            </Link>
            <Link to="/sign-up" onClick={() => setMenuOpen(false)}>
              Start free
            </Link>
          </nav>
        )}
      </header>

      <main id="main">{children}</main>

      <footer className={styles.footer}>
        <div className="site-wrap">
          <div className={styles.footerGrid}>
            <div>
              <div className={styles.brand}>
                <span className={styles.mark}>Vahi</span>
              </div>
              <p className={styles.footerBlurb}>
                Billing, purchases, GST returns and books in one place — with the
                double-entry discipline of a Tally file.
              </p>
            </div>

            <FooterColumn title="Product">
              <Link to="/product">Overview</Link>
              <Link to="/pricing">Pricing</Link>
              <Link to="/security">Security</Link>
            </FooterColumn>

            <FooterColumn title="Company">
              <a href="mailto:hello@vahi.in">Contact</a>
              <a href="mailto:careers@vahi.in">Careers</a>
            </FooterColumn>

            <FooterColumn title="Legal">
              <a href="/terms">Terms</a>
              <a href="/privacy">Privacy</a>
              <a href="/dpa">Data processing</a>
            </FooterColumn>
          </div>

          <div className={styles.footerBase}>
            <span>© {new Date().getFullYear()} Vahi. All rights reserved.</span>
            <span className={styles.footerNote}>
              Data resident in India · ap-south-1
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FooterColumn({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div className={styles.footerCol}>
      <h2 className="site-eyebrow">{title}</h2>
      {children}
    </div>
  );
}

function MenuIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M2 4h12M2 8h12M2 12h12" strokeLinecap="round" />
    </svg>
  );
}
