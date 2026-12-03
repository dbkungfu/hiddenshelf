// A small card that appears when the mouse rests on a game on the wall: the facts you would otherwise
// open the game to find. Touch screens use press-and-hold quick actions instead, so this is mouse only.
import { clamp } from './util.js';

export function initPeek({ zone, gameFrom, build, blocked }) {
  let timer = 0, card = null, cur = null, token = 0;

  const hide = () => { clearTimeout(timer); timer = 0; token++; card?.remove(); card = null; cur = null; };

  function show(tile, g) {
    hide();
    const my = ++token;
    card = document.createElement('div');
    card.className = 'peek';
    card.setAttribute('role', 'tooltip');
    document.body.append(card);
    cur = tile;
    Promise.resolve(build(g, card)).then(() => {
      if (my !== token || !card) return;
      const r = tile.getBoundingClientRect();
      const w = card.offsetWidth, h = card.offsetHeight;
      const right = r.right + 12 + w <= innerWidth - 8;
      const x = right ? r.right + 12 : Math.max(8, r.left - 12 - w);
      card.style.left = `${x}px`;
      card.style.top = `${clamp(r.top + 10, 64, innerHeight - h - 10)}px`;
      card.classList.add('in');
    });
  }

  zone.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || blocked?.()) return;
    const tile = e.target.closest?.('.tile');
    if (!tile || tile === cur) return;
    const g = gameFrom(tile);
    if (!g) return;
    clearTimeout(timer);
    timer = setTimeout(() => show(tile, g), 520);
  });
  zone.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'mouse') return;
    const to = e.relatedTarget;
    if (cur && to && cur.contains(to)) return;
    const tile = e.target.closest?.('.tile');
    if (tile && to && tile.contains(to)) return;
    hide();
  });
  zone.addEventListener('scroll', hide, { capture: true, passive: true });
  window.addEventListener('pointerdown', hide, true);
  window.addEventListener('keydown', hide, true);
  window.addEventListener('blur', hide);
}
