import { useLayoutEffect, type RefObject } from 'react';

/**
 * Lets the public pages arrive as they are scrolled to.
 *
 * Only what starts below the fold is held back, and it is this script that
 * hides it — so if the script never runs, the page is simply all there. The
 * movement itself is `[data-reveal]` in recipes/motion.css.
 */
export function useReveal(root: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const container = root.current;
    if (!container || typeof IntersectionObserver !== 'function') return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute('data-reveal', 'in');
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );

    const held: HTMLElement[] = [];
    for (const block of container.querySelectorAll<HTMLElement>('.site-section > .site-wrap > *')) {
      // A grid arrives card by card; anything else arrives whole.
      const grid = getComputedStyle(block).display === 'grid' && block.children.length > 1;
      const parts = grid ? ([...block.children] as HTMLElement[]) : [block];

      parts.forEach((part, index) => {
        if (part.getBoundingClientRect().top < window.innerHeight) return;
        part.setAttribute('data-reveal', 'wait');
        // Capped, so the last card of a long grid is not kept waiting.
        part.style.setProperty('--i', String(Math.min(index, 5)));
        held.push(part);
        observer.observe(part);
      });
    }

    return () => {
      observer.disconnect();
      for (const part of held) part.removeAttribute('data-reveal');
    };
  }, [root]);
}
