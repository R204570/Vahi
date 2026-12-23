import { flushSync } from 'react-dom';

/**
 * Applies a state change as a crossfade where the browser can, and plainly
 * where it cannot. For changes that repaint everything at once, such as the
 * theme; page changes go through the router, which does this itself.
 */
export function soften(change: () => void): void {
  if (typeof document.startViewTransition !== 'function') {
    change();
    return;
  }
  const transition = document.startViewTransition(() => flushSync(change));
  // Rejects when the tab is hidden or another transition cuts in. The change
  // itself has still been applied, so there is nothing to handle.
  transition.ready.catch(() => undefined);
}
