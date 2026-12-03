// Press and hold a game (or right-click it) and a ring of round buttons opens around your finger:
// open it, change its status, or toggle Cull, without opening the game page.
// Slide onto a button and let go, or lift your finger and tap one.
import { icon } from './icons.js';
import { clamp } from './util.js';

const R = 92;            // ring radius
const BTN = 52;          // button size
const HOLD_MS = 480;

/**
 * opts: { zones: [element], gameFrom(event) -> game|null, actions(game) -> [{ id, label, icon, on, run }],
 *         cancel(), blocked() -> bool }
 */
export function initQuick(opts) {
  let timer = 0, sx = 0, sy = 0, menu = null, suppress = false, current = null;

  const close = () => {
    if (!menu) return;
    menu.root.remove(); menu = null;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  const hit = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.qi') || null;
  const setHover = (btn) => {
    if (!menu) return;
    menu.items.forEach((b) => b.classList.toggle('hot', b === btn));
    menu.name.textContent = btn ? btn.dataset.label : current.title;
    menu.name.classList.toggle('act', !!btn);
  };
  const onMove = (e) => {
    if (!menu || !menu.down) return;
    if (!menu.moved && Math.hypot(e.clientX - menu.x, e.clientY - menu.y) > 14) menu.moved = true;     // a button the finger happens to rest on is not a choice
    if (menu.moved) setHover(hit(e));
  };
  const onUp = (e) => {
    if (!menu) return;
    const was = menu.down; menu.down = false;
    if (was) menu.releasedAt = performance.now();
    const b = was && menu.moved ? hit(e) : null;
    if (b) b.click();
  };

  function open(g, x, y) {
    close();
    current = g;
    const acts = opts.actions(g);
    const W = innerWidth, H = innerHeight, m = R + BTN / 2 + 10;
    const cx = clamp(x, m, W - m), cy = clamp(y, m + 56, H - m);
    const root = document.createElement('div');
    root.className = 'qmenu';
    root.setAttribute('role', 'menu');
    root.setAttribute('aria-label', `Quick actions for ${g.title}`);
    const name = document.createElement('div');
    name.className = 'qname';
    name.textContent = g.title;
    name.style.left = `${cx}px`; name.style.top = `${cy}px`;
    const items = acts.map((a, i) => {
      const ang = (-90 + (360 / acts.length) * i) * Math.PI / 180;
      const b = document.createElement('button');
      b.type = 'button'; b.className = `qi${a.on ? ' on' : ''}`;
      b.setAttribute('role', 'menuitem'); b.setAttribute('aria-label', a.label); b.dataset.label = a.label;
      b.style.left = `${cx + Math.cos(ang) * R - BTN / 2}px`;
      b.style.top = `${cy + Math.sin(ang) * R - BTN / 2}px`;
      b.style.animationDelay = `${i * 22}ms`;
      b.append(icon(a.icon, 'ic'));
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        // lifting a finger that rests on a button sends it a click too; that is not a choice
        if (menu && !menu.moved && menu.releasedAt && performance.now() - menu.releasedAt < 400) return;
        close(); try { await a.run(g); } catch (err) { console.warn(err); } });
      b.addEventListener('pointerenter', () => setHover(b));
      b.addEventListener('focus', () => setHover(b));
      return b;
    });
    root.append(name, ...items);
    root.addEventListener('pointerdown', (e) => { if (!e.target.closest('.qi')) close(); });
    root.addEventListener('contextmenu', (e) => { e.preventDefault(); if (performance.now() - menu.t > 900) close(); });      // a touch hold also fires one of these; ignore it
    document.body.append(root);
    menu = { root, items, name, down: true, moved: false, x, y, t: performance.now() };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
  }

  const inZone = (t) => opts.zones.some((z) => z && z.contains(t));

  document.addEventListener('pointerdown', (e) => {
    if (menu || e.button > 0 || opts.blocked?.() || !inZone(e.target)) return;
    if (e.target.closest('.check, .navbtn, button.rail-letter')) return;
    const g = opts.gameFrom(e);
    if (!g) return;
    sx = e.clientX; sy = e.clientY;
    clearTimeout(timer);
    timer = setTimeout(() => {
      opts.cancel?.();
      suppress = true; setTimeout(() => { suppress = false; }, 1000);
      open(g, sx, sy);
    }, HOLD_MS);
  }, true);
  document.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 9) { clearTimeout(timer); timer = 0; } }, true);
  for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { clearTimeout(timer); timer = 0; }, true);

  // right-click does the same on a computer
  document.addEventListener('contextmenu', (e) => {
    if (opts.blocked?.() || !inZone(e.target)) return;
    if (menu || suppress) { e.preventDefault(); return; }       // the hold already opened the ring
    const g = opts.gameFrom(e);
    if (!g) return;
    e.preventDefault();
    clearTimeout(timer); opts.cancel?.();
    open(g, e.clientX, e.clientY);
    menu.down = false;
  }, true);

  // the release that ends a hold must not also open or select the game
  document.addEventListener('click', (e) => { if (suppress && !e.target.closest?.('.qmenu')) { e.preventDefault(); e.stopPropagation(); suppress = false; } }, true);
  document.addEventListener('dragstart', () => { clearTimeout(timer); });
}
