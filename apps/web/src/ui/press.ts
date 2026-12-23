/**
 * What a button does when it is pressed: it gives under the finger, a ripple
 * spreads from the point of contact, and it springs back on release.
 *
 * One listener for the document rather than a wrapper on each button, so a
 * plain `<button>` in a feature presses like every other. Scripted rather than
 * `:active` because a quick tap on a phone is over before a transition has
 * begun; here the press always plays through.
 *
 * The ripple is drawn by `::after` in recipes/motion.css.
 */
const PRESSABLE = 'button, nav a';
const RELEASES = ['pointerup', 'pointercancel', 'dragend'] as const;

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function startPressFeedback(): void {
  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const target = pressable(event.target);
    if (!target) return;
    ripple(target, event.clientX, event.clientY);
    squeeze(target);
  });

  // Enter and Space arrive as a click with no pointer behind it.
  document.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    const target = pressable(event.target);
    if (target) ripple(target);
  });
}

function pressable(target: EventTarget | null): HTMLElement | null {
  const found = target instanceof Element ? target.closest<HTMLElement>(PRESSABLE) : null;
  return found?.matches(':disabled') ? null : found;
}

function ripple(target: HTMLElement, x?: number, y?: number): void {
  const box = target.getBoundingClientRect();
  target.style.setProperty('--press-x', x === undefined ? '50%' : `${x - box.left}px`);
  target.style.setProperty('--press-y', y === undefined ? '50%' : `${y - box.top}px`);

  // Less motion: the whole button tints and fades, and nothing spreads.
  const from = calm() ? '150%' : '0%';
  target.animate(
    [
      { '--press-spread': from, opacity: 0.28 },
      { '--press-spread': '150%', opacity: 0 },
    ],
    { duration: 650, easing: 'cubic-bezier(0.25, 0.6, 0.35, 1)', pseudoElement: '::after' },
  );
}

function squeeze(target: HTMLElement): void {
  if (calm()) return;

  // `scale`, not `transform`, so it adds to whatever transform is in place.
  const down = target.animate([{ scale: '1' }, { scale: '0.94' }], {
    duration: 110,
    easing: 'ease-out',
    fill: 'forwards',
  });

  const release = () => {
    for (const name of RELEASES) document.removeEventListener(name, release);
    // Waits for the press to land, so even the fastest tap is seen.
    void down.finished
      .then(() => {
        target.animate([{ scale: '0.94' }, { scale: '1.025', offset: 0.55 }, { scale: '1' }], {
          duration: 380,
          easing: 'ease-out',
        });
        down.cancel();
      })
      .catch(() => undefined);
  };
  for (const name of RELEASES) document.addEventListener(name, release);
}
