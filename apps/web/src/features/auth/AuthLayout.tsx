import { Link } from '../../ui/primitives/Link.tsx';
import type { ReactNode } from 'react';
import styles from './AuthLayout.module.css';

/**
 * The bare split panel every authentication screen sits in (PRD §6.2).
 *
 * Shared so that sign-in, sign-up, forgot and reset are visibly one flow rather
 * than four pages that happen to be adjacent. The left panel carries the
 * argument; the right is the shortest path to being signed in.
 *
 * The brand links home, because someone who arrived at sign-in by accident
 * needs a way back that is not the browser's back button.
 */
export function AuthLayout({
  title,
  lead,
  children,
  footer,
}: {
  readonly title: string;
  readonly lead?: string;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  return (
    <div data-context="site" className={styles.split}>
      <aside className={styles.pitch}>
        <Link to="/" className={styles.brand} aria-label="Vahi home">
          <span className={styles.mark}>Vahi</span>
          <span className={styles.dot} aria-hidden="true" />
        </Link>

        <p className={styles.line}>
          Books that <em>close themselves.</em>
        </p>

        <dl className={styles.points}>
          <div>
            <dt>Gapless by construction</dt>
            <dd>
              Invoice numbers are allocated under a lock inside the posting
              transaction, so a failed save returns the number instead of leaving
              a hole an officer will ask about.
            </dd>
          </div>
          <div>
            <dt>The ledger cannot go out of balance</dt>
            <dd>
              Not "should not" — the database rejects an unbalanced voucher at
              commit, whatever the application believes.
            </dd>
          </div>
          <div>
            <dt>Every change is on the record</dt>
            <dd>A hash-chained audit trail that nobody, including us, can edit.</dd>
          </div>
        </dl>

        <p className={styles.foot}>Made for Indian GST · Data resident in India</p>
      </aside>

      <main className={styles.panel}>
        <div className={styles.form}>
          <header className={styles.head}>
            <h1>{title}</h1>
            {lead && <p>{lead}</p>}
          </header>

          {children}

          {footer && <div className={styles.footer}>{footer}</div>}
        </div>
      </main>
    </div>
  );
}
