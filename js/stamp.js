// A short stamp on the game when its status changes: SOLD slams down, a gift ribbon for Given away,
// a heart pops for Wish, Got it! sparkles, Cull is taped across. Purely a reward for the action;
// it is skipped when the person has asked their device for less motion.
import { icon } from './icons.js';
import { REDUCED } from './util.js';

const KINDS = {
  owned: { word: 'Owned', ic: 'owned' },
  got: { word: 'Got it!', ic: 'owned' },
  sold: { word: 'Sold', ic: 'sold' },
  given_away: { word: 'Given away', ic: 'given_away' },
  wish: { word: 'Wish', ic: 'wish' },
  cull: { word: 'Cull', ic: 'cull' },
  keep: { word: 'Keep', ic: 'owned' },
  played: { word: 'Played!', ic: 'played' },
};

/** kind: one of the keys above. anchor: the element to stamp over (the game's box or cover); the screen centre if missing. */
export function stamp(kind, anchor) {
  const k = KINDS[kind];
  if (!k) return;
  navigator.vibrate?.(14);
  if (REDUCED.matches) return;
  const r = anchor?.getBoundingClientRect?.();
  const ok = r && r.width > 20 && r.height > 20;
  const cx = ok ? r.left + r.width / 2 : innerWidth / 2, cy = ok ? r.top + r.height / 2 : innerHeight / 2;
  const w = ok ? Math.min(r.width * 0.86, 340) : 280;
  const s = document.createElement('div');
  s.className = `stamp k-${kind}`;
  s.style.cssText = `left:${cx}px;top:${cy}px;--sw:${w}px`;
  s.setAttribute('aria-hidden', 'true');
  const inner = document.createElement('div');
  inner.className = 'in';
  const b = document.createElement('b');
  b.textContent = k.word;
  inner.append(icon(k.ic, 'ic big'), b);
  s.append(inner);
  if (kind === 'got' || kind === 'wish') {
    for (let i = 0; i < 9; i++) {
      const p = document.createElement('i');
      p.className = 'sp';
      p.style.setProperty('--a', `${i * 40 + (i % 2) * 14}deg`);
      p.style.setProperty('--d', `${(kind === 'got' ? 0.62 : 0.5) + (i % 3) * 0.12}`);
      s.append(p);
    }
  }
  document.body.append(s);
  setTimeout(() => s.remove(), 1700);
}
