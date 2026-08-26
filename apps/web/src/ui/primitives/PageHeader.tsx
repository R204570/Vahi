import type { ReactNode } from 'react';
import styles from './PageHeader.module.css';

/**
 * The top of every page: what this is, how much of it there is, and what you
 * can do about it.
 *
 * The count sits beside the title rather than under it because "Invoices 412"
 * answers the first question people ask on arriving at a list.
 */
export function PageHeader({
  title,
  count,
  subtitle,
  actions,
}: {
  readonly title: string;
  readonly count?: number;
  readonly subtitle?: string;
  readonly actions?: ReactNode;
}) {
  return (
    <header className={styles.head}>
      <div>
        <h1 className={styles.title}>
          {title}
          {count !== undefined && (
            <span className={styles.count} data-numeric>
              {count}
            </span>
          )}
        </h1>
        {subtitle && <p className={styles.sub}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
