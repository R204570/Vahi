import type { ReactNode } from 'react';
import { Surface } from './Surface.tsx';
import styles from './Table.module.css';

/**
 * The data table.
 *
 * This is where an accounting product lives, so the details are not cosmetic:
 * numeric columns are right-aligned and tabular so figures line up digit for
 * digit; the header sticks so you still know what column you are in at row 300;
 * and row height comes from the density token, so dense and comfortable are one
 * component (TR-3.4.6).
 *
 * Rendered as a real `<table>` with real `<th scope>`, because a grid of divs
 * is unnavigable with a screen reader.
 */

export interface Column<T> {
  readonly key: string;
  readonly header: ReactNode;
  readonly align?: 'left' | 'right';
  readonly width?: string;
  /** Monospace and tabular. Set for anything the eye reads as a figure. */
  readonly numeric?: boolean;
  /**
   * Where the cell goes when a row becomes a card on a phone — see
   * recipes/stack.css. A table stacks only if one of its columns is the
   * `title`; without one it stays a table and scrolls, which is right for a
   * trial balance, where the columns are the point.
   */
  readonly slot?: 'title' | 'aside' | 'subtitle' | 'note';
  readonly render: (row: T) => ReactNode;
}

export interface TableProps<T> {
  readonly caption: string;
  readonly columns: readonly Column<T>[];
  readonly rows: readonly T[];
  readonly rowKey: (row: T) => string;
  readonly onRowClick?: (row: T) => void;
  readonly empty?: ReactNode;
  readonly loading?: boolean;
}

export function Table<T>({
  caption,
  columns,
  rows,
  rowKey,
  onRowClick,
  empty,
  loading,
}: TableProps<T>) {
  if (loading) return <TableSkeleton columns={columns.length} />;

  if (rows.length === 0) {
    return <Surface role="empty">{empty ?? <p>Nothing here yet.</p>}</Surface>;
  }

  const stacks = columns.some((column) => column.slot === 'title');

  return (
    <div className={styles.scroll}>
      <table className={styles.table} data-stack={stacks || undefined} role="table">
        {/* Announced by screen readers, invisible on screen — the table needs a
            name, and a visible one would repeat the card heading above it. */}
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                role="columnheader"
                data-column={column.key}
                style={column.width ? { width: column.width } : undefined}
                data-align={column.align ?? (column.numeric ? 'right' : 'left')}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              role="row"
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              data-clickable={onRowClick ? 'true' : undefined}
              // A clickable row must be reachable and operable from the keyboard,
              // or the whole table is mouse-only.
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={
                onRowClick
                  ? (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  role="cell"
                  data-column={column.key}
                  data-slot={column.slot}
                  data-label={
                    !column.slot && typeof column.header === 'string' ? column.header : undefined
                  }
                  data-align={column.align ?? (column.numeric ? 'right' : 'left')}
                  data-numeric={column.numeric || undefined}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Shaped like the table it replaces, so the layout does not jump when data
 * arrives. A spinner in the middle of an empty card moves everything twice.
 */
function TableSkeleton({ columns }: { readonly columns: number }) {
  return (
    <div className={styles.scroll} aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading</span>
      <table className={styles.table}>
        <tbody>
          {Array.from({ length: 6 }, (_, row) => (
            <tr key={row}>
              {Array.from({ length: columns }, (_, cell) => (
                <td key={cell}>
                  <span className={styles.shimmer} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
