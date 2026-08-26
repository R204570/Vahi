import { useEffect, useState } from 'react';
import { Icons } from './Icon.tsx';
import styles from './SearchInput.module.css';

/**
 * A search box that does not fire a request on every keystroke.
 *
 * Debounced at 250ms — long enough that typing "Sunrise" is one query rather
 * than seven, short enough that the list still feels live. The input itself
 * stays uncontrolled-feeling: the visible value updates immediately and only
 * the callback waits.
 */
export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  delay = 250,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  readonly delay?: number;
}) {
  const [local, setLocal] = useState(value);

  useEffect(() => {
    if (local === value) return;
    const timer = setTimeout(() => onChange(local), delay);
    return () => clearTimeout(timer);
  }, [local, value, onChange, delay]);

  return (
    <div className={styles.search}>
      <Icons.search size={13} />
      <input
        type="search"
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {local && (
        <button type="button" onClick={() => setLocal('')} aria-label="Clear search">
          <Icons.close size={12} />
        </button>
      )}
    </div>
  );
}
