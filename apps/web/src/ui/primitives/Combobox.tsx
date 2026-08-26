import { useEffect, useId, useMemo, useRef, useState } from 'react';
import styles from './Combobox.module.css';

/**
 * Type-ahead that also accepts what you typed.
 *
 * The distinction matters for invoice entry. A plain select forces every line
 * to reference a saved item, which means stopping to create a master record for
 * something you will sell once. A plain text field means retyping the
 * description, HSN and rate of a thing you sell every week. This does both: the
 * list narrows as you type, and if nothing matches, the text stands on its own.
 *
 * Implements the ARIA combobox pattern properly — `aria-activedescendant` and
 * arrow keys rather than moving focus, so the caret stays in the input and the
 * screen reader announces the highlighted option without losing the typed text.
 */
export interface ComboboxOption {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly trailing?: string;
}

export function Combobox({
  value,
  onTextChange,
  onSelect,
  options,
  placeholder,
  ariaLabel,
  className,
}: {
  readonly value: string;
  readonly onTextChange: (text: string) => void;
  readonly onSelect: (option: ComboboxOption) => void;
  readonly options: readonly ComboboxOption[];
  readonly placeholder?: string;
  readonly ariaLabel: string;
  readonly className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const wrapper = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const query = value.trim().toLowerCase();
    if (!query) return options.slice(0, 8);
    return options
      .filter(
        (o) =>
          o.label.toLowerCase().includes(query) || (o.hint ?? '').toLowerCase().includes(query),
      )
      .slice(0, 8);
  }, [options, value]);

  // A click anywhere else closes the list. Without this it stays open behind
  // whatever the user moved on to.
  useEffect(() => {
    if (!open) return;
    const onDocumentClick = (event: MouseEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocumentClick);
    return () => document.removeEventListener('mousedown', onDocumentClick);
  }, [open]);

  const choose = (option: ComboboxOption) => {
    onSelect(option);
    setOpen(false);
  };

  return (
    <div ref={wrapper} className={[styles.wrap, className].filter(Boolean).join(' ')}>
      <input
        className={styles.input}
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[highlighted] ? `${id}-opt-${highlighted}` : undefined}
        aria-label={ariaLabel}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onTextChange(e.target.value);
          setOpen(true);
          setHighlighted(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setHighlighted((h) => Math.min(h + 1, matches.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlighted((h) => Math.max(h - 1, 0));
          } else if (e.key === 'Enter' && open && matches[highlighted]) {
            // Only intercept Enter when a suggestion is highlighted; otherwise
            // it belongs to the form, which adds the next line.
            e.preventDefault();
            choose(matches[highlighted]!);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />

      {open && matches.length > 0 && (
        <ul className={styles.list} id={`${id}-list`} role="listbox" aria-label={ariaLabel}>
          {matches.map((option, index) => (
            <li
              key={option.id}
              id={`${id}-opt-${index}`}
              role="option"
              aria-selected={index === highlighted}
              data-highlighted={index === highlighted || undefined}
              className={styles.option}
              // mousedown, not click: click fires after blur, by which point
              // the list has already closed and the selection is lost.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(option);
              }}
              onMouseEnter={() => setHighlighted(index)}
            >
              <span className={styles.label}>{option.label}</span>
              {option.hint && <span className={styles.hint}>{option.hint}</span>}
              {option.trailing && <span className={styles.trailing}>{option.trailing}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
