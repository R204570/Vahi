import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

/**
 * Wheel scrolling that glides to a stop instead of stepping.
 *
 * Mouse wheels and trackpads only: a phone already scrolls with momentum of its
 * own, and imitating it in script makes it worse. Not started at all for
 * someone who has asked for less motion.
 */
let lenis: Lenis | null = null;

export function startSmoothScroll(): void {
  if (lenis || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  lenis = new Lenis({
    lerp: 0.14,
    wheelMultiplier: 0.9,
    autoRaf: true,
    // Wide tables and dropdown lists keep their own scrolling.
    allowNestedScroll: true,
    // With the phone menu open the page behind is locked. Scripted scrolling
    // would ignore that, so the wheel is handed back to the browser.
    prevent: () => document.querySelector('[data-nav-open]') !== null,
  });
}

/**
 * Drops any glide still in progress. Called when the page changes: otherwise
 * the tail of the last page's scroll drags the new one away from its top.
 */
export function settleScroll(): void {
  lenis?.stop();
  lenis?.start();
}
