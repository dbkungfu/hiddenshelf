// Auto rotation for the carousel (1.46.0; 10 s idle since 1.46.1): after 10 s without any tap, click, key, wheel or touch, the carousel
// glides on to the next game every 3.5 s (wrapping round), and stops the moment you touch anything. A small
// toggle in the corner of the carousel switches it; the choice is kept in localStorage 'shelf.auto' and is on
// by default (off by default when the device asks for less motion). It only runs while the carousel is the view
// on screen, no game page or window is open, the page is visible and there are at least two games.
const KEY = 'shelf.auto';
export const IDLE_MS = 10000, STEP_MS = 3500;

let last = Date.now(), lastStep = 0, timer = 0, can = () => false, step = () => {}, onPaint = () => {};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };

export const isOn = () => (stored() ? stored() === 'on' : !reduced());
export function setOn(v) {
  try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* storage blocked */ }
  last = Date.now();
  onPaint();
}

const touched = () => { last = Date.now(); };

/** canRun(): may it rotate right now; next(): move one game on; paint(): redraw the toggle. */
export function init({ canRun, next, paint }) {
  can = canRun; step = next; onPaint = paint || onPaint;
  for (const ev of ['pointerdown', 'wheel', 'keydown', 'touchstart']) document.addEventListener(ev, touched, { capture: true, passive: true });
  document.addEventListener('visibilitychange', touched);
  clearInterval(timer);
  timer = setInterval(() => {
    const now = Date.now();
    if (!isOn() || now - last < IDLE_MS || now - lastStep < STEP_MS || !can()) return;
    lastStep = now;
    step();
  }, 250);
  onPaint();
}
