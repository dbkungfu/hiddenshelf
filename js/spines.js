// Box shelf: the games sit in a white cube shelf, like board games on an IKEA Kallax. Some cubes hold
// boxes standing side by side, some hold a pile of boxes lying flat, as real game shelves do. What you
// see is the side of each box. Its thickness comes from the game's weight, its colour from the cover.
// Tap a box and the game's page opens. Nothing here loads an image, so even a long collection stays light.
import { el, fill, clamp, REDUCED } from './util.js';

const UNIT_PAD = 12;        // the white frame around a block of cubes
const BOARD = 12;           // thickness of the boards between cubes
const SIDE = 16;            // space left and right of the shelf
const TIERS = 3;            // rows of cubes per shelf unit: 3 rows, 5 columns on a computer, 2 columns on a phone
const IN_PAD = 8;           // space between a cube's wall and the boxes
const GAP = 2;

function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

/** Dark or light lettering, whichever reads better on the colour. */
function inkFor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#fff';
  const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1a1620' : '#fff8ec';
}

// ---- the odds and ends that fill the empty space ------------------------------------------------
// Dice, meeples, coin stacks, wooden cubes and decks of cards, drawn with CSS, some stacked on others.
export function rngFrom(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, list) => list[Math.floor(r() * list.length)];
const DICE = [['#f2eee2', '#222'], ['#d9473f', '#fff'], ['#3d6fc7', '#fff'], ['#2f9b63', '#fff'], ['#262626', '#fff'], ['#e7b93b', '#222'], ['#8b5bd0', '#fff']];
const PIPS = { 1: [[50, 50]], 2: [[27, 27], [73, 73]], 3: [[25, 25], [50, 50], [75, 75]], 4: [[27, 27], [73, 27], [27, 73], [73, 73]], 5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]], 6: [[30, 24], [70, 24], [30, 50], [70, 50], [30, 76], [70, 76]] };
const MEEPLES = ['#d9473f', '#3d6fc7', '#2f9b63', '#e7b93b', '#8b5bd0', '#e8e4d8', '#e0803a', '#1f1f1f'];
const COINS = [['#f0c64a', '#b98a14'], ['#d9dde2', '#8e969f'], ['#d9873f', '#92501b'], ['#7fd0a8', '#3f8f6d']];
const WOODS = ['#c98f55', '#a8693a', '#e0b273', '#8a5a33', '#d9473f', '#3d6fc7'];
const MEEPLE_PATH = 'M10 8.5L3.6 9.8 3 11.4l3.7 2.3-1.1 6.7h4.3L12 16.8l2.1 3.6h4.3l-1.1-6.7L21 11.4l-.6-1.6L14 8.5z';

export function die(u, r, forced = 0) {
  const sz = Math.round(u * (0.9 + r() * 0.25)), [bg, pip] = pick(r, DICE), v = forced || 1 + Math.floor(r() * 6);
  const layers = PIPS[v].map(([x, y]) => `radial-gradient(circle at ${x}% ${y}%, ${pip} 0 9%, transparent 10%)`).join(',');
  const n = el('i', { class: 'dc die' });
  n.style.cssText = `width:${sz}px;height:${sz}px;background:${layers},linear-gradient(135deg,rgba(255,255,255,.35),rgba(0,0,0,.18)),${bg};transform:rotate(${Math.round((r() - 0.5) * 34)}deg)`;
  return { node: n, w: Math.round(sz * 1.15), h: sz, kind: 'die' };
}
function meeple(u, r, lying) {
  const h = Math.round(u * (lying ? 1.15 : 1.5)), w = Math.round(h * 0.92), c = pick(r, MEEPLES);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'dc meeple'); svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = `width:${w}px;height:${h}px;color:${c};${lying ? `transform:rotate(${r() < 0.5 ? 78 : -78}deg)` : `transform:rotate(${Math.round((r() - 0.5) * 12)}deg)`}`;
  const head = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  head.setAttribute('cx', '12'); head.setAttribute('cy', '5.5'); head.setAttribute('r', '3');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', MEEPLE_PATH); svg.append(head, path);
  return { node: svg, w: lying ? Math.round(h * 1.1) : w + 2, h: lying ? Math.round(w * 0.9) : h, kind: 'meeple' };
}
function coins(u, r) {
  const n = 3 + Math.floor(r() * 6), w = Math.round(u * (1.15 + r() * 0.35)), h = Math.max(3, Math.round(u * 0.2)), [hi, lo] = pick(r, COINS);
  const wrap = el('div', { class: 'dc coins' });
  for (let i = 0; i < n; i++) {
    const c = el('i', { class: 'coin' });
    c.style.cssText = `--ch:${h}px;width:${w}px;height:${h}px;margin-left:${Math.round((r() - 0.5) * 3)}px;background:linear-gradient(180deg,${hi},${lo});`;
    wrap.append(c);
  }
  return { node: wrap, w: w + 4, h: Math.round(n * h * 0.78 + h * 0.4), kind: 'coins' };
}
function woodCubes(u, r) {
  const c = Math.round(u * 0.72), wrap = el('div', { class: 'dc wood' }), bottom = r() < 0.5 ? 2 : 3;
  const row = (n) => { const d = el('div', { class: 'wrow' }); for (let i = 0; i < n; i++) { const k = el('i', { class: 'wcube' }); k.style.cssText = `width:${c}px;height:${c}px;background:${pick(r, WOODS)};transform:rotate(${Math.round((r() - 0.5) * 10)}deg)`; d.append(k); } return d; };
  wrap.append(row(1), row(bottom));
  return { node: wrap, w: bottom * (c + 1) + 2, h: Math.round(c * 2), kind: 'wood' };
}
function deck(u, r) {
  const w = Math.round(u * 1.9), h = Math.round(u * (0.45 + r() * 0.25)), hue = Math.floor(r() * 360);
  const n = el('i', { class: 'dc deck' });
  n.style.cssText = `width:${w}px;height:${h}px;background:repeating-linear-gradient(45deg,hsl(${hue} 55% 38%) 0 3px,hsl(${hue} 55% 46%) 3px 6px);transform:rotate(${Math.round((r() - 0.5) * 10)}deg)`;
  return { node: n, w: w + 4, h, kind: 'deck' };
}
/** One thing, or a small stack: something on top of something else. */
function oddment(u, r, maxH) {
  const roll = r();
  let base, top = null;
  if (roll < 0.22) { base = die(u, r); if (r() < 0.45) top = die(u * 0.9, r); }
  else if (roll < 0.42) base = meeple(u, r, false);
  else if (roll < 0.6) { base = coins(u, r); if (r() < 0.4) top = r() < 0.5 ? die(u * 0.8, r) : meeple(u, r, true); }
  else if (roll < 0.78) base = woodCubes(u, r);
  else { base = deck(u, r); if (r() < 0.6) top = r() < 0.5 ? die(u * 0.85, r) : meeple(u, r, r() < 0.5); }
  if (!top) return base.h <= maxH ? base : null;
  const w = Math.max(base.w, top.w), h = base.h + top.h - 1;
  if (h > maxH) return base.h <= maxH ? base : null;
  const wrap = el('div', { class: 'dc stack' }, top.node, base.node);       // the top one sits above the base
  return { node: wrap, w, h };
}
/** Fill the free space of a cube. room is the free width (standing boxes) or the free height above the pile (flat boxes). */
function furnish(cube, flat, room, u, seed) {
  const r = rngFrom(seed);
  const min = Math.round(u * 0.95);
  if (room < min) return;
  const row = el('div', { class: `decor${flat ? ' top' : ''}`, 'aria-hidden': 'true' });
  let left = room, count = 0;
  const widthRoom = flat ? cube.clientWidth || 0 : 0;
  let wLeft = flat ? (widthRoom ? widthRoom - 24 : u * 9) : room;
  for (let tries = 0; tries < 8 && count < (flat ? 3 : 5); tries++) {
    const it = oddment(u, r, flat ? left - 2 : 9999);
    if (!it) continue;
    if (flat) { if (it.w > wLeft) continue; wLeft -= it.w + 4; }
    else { if (it.w > left - 2) continue; left -= it.w + 4; }
    row.append(it.node); count++;
  }
  if (count) flat ? cube.prepend(row) : cube.append(row);
}

export class Spines {
  /**
   * opts: { host, item(i) -> game, status(i), cull(i), colors(game) -> [c1, c2], boxSize(game) -> size or '', onOpen(i) }
   */
  constructor(opts) {
    Object.assign(this, opts);
    this.scroller = this.host.querySelector('.spine-scroll');
    this.n = 0;
    this.els = [];
    this.lastW = 0;
    this.scroller.addEventListener('click', (e) => {
      const sp = e.target.closest('.spine');
      if (sp) this.onOpen(Number(sp.dataset.i));
    });
    // the shelves stand side by side: arrows at the edges (and a swipe, or the arrow keys) go to the next one
    const arrow = (dir, label, path) => {
      const b = el('button', { type: 'button', class: `shelfnav ${dir < 0 ? 'prev' : 'next'}`, 'aria-label': label, hidden: true });
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
      b.addEventListener('click', () => this.stepPage(dir));
      return b;
    };
    this.prevBtn = arrow(-1, 'Previous shelf', 'M15 5l-7 7 7 7');
    this.nextBtn = arrow(1, 'Next shelf', 'M9 5l7 7-7 7');
    this.host.append(this.prevBtn, this.nextBtn);
    let raf = 0;
    this.scroller.addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; this.syncNav(); });
    }, { passive: true });
    let t = 0;
    new ResizeObserver(() => {
      if (!this.visible) return;
      if (Math.abs(this.scroller.clientWidth - this.lastW) < 2) return;
      clearTimeout(t); t = setTimeout(() => this.rebuild(), 120);
    }).observe(this.scroller);
  }

  get visible() { return this.scroller.clientWidth > 0; }

  // ---- building ----------------------------------------------------------------
  /**
   * Size of one box, in pixels, for a cube of the given width. Real boxes: a Kallax cube is about 13 inches,
   * so a standard box (12 inches tall, 2 to 3 thick) nearly fills it, a small box is half that tall,
   * a thin box is slim, a large box is 4 to 5 inches thick and a giant one is fatter still.
   * Without a size (or with "random") it is guessed from the game's weight.
   */
  dims(g, cube, flat) {
    const h = hash(g.id), j = (h % 7) / 6;                       // 0..1, steady for a game
    const size = this.boxSize ? this.boxSize(g) : '';
    const w = g.weight > 0 ? g.weight : 2.2;
    // [tall low, tall high, thick low, thick high, flat width low, flat width high] as shares of the cube
    const T = {
      small: [0.5, 0.64, 0.085, 0.14, 0.55, 0.72],
      thin: [0.84, 0.92, 0.075, 0.11, 0.9, 1.0],
      medium: [0.86, 0.94, 0.16, 0.23, 0.92, 1.0],
      large: [0.9, 0.97, 0.25, 0.33, 0.96, 1.0],
      xlarge: [0.96, 1.0, 0.34, 0.42, 1.0, 1.0],
    }[size];
    const lerp = (a, b) => a + (b - a) * j;
    if (flat) {                                                    // lying down: the thickness is the height
      const thick = T ? lerp(T[2], T[3]) : clamp(0.085 + w * 0.022 + ((h % 5) - 2) * 0.004, 0.09, 0.17);
      const wide = T ? lerp(T[4], T[5]) : 0.9 + ((h >> 5) % 5) * 0.025;
      return { thick: Math.round(cube * Math.min(thick, 0.3)), wide: Math.round((cube - IN_PAD * 2) * wide), lean: false };
    }
    if (T) return { thick: Math.round(cube * lerp(T[2], T[3])), tall: Math.min(Math.round(cube * lerp(T[0], T[1])), cube - 14), lean: size !== 'xlarge' && h % 17 === 0 };
    const share = clamp(0.12 + w * 0.032 + ((h % 7) - 3) * 0.006, 0.12, 0.28);        // a thin card game to a fat strategy box
    return { thick: Math.round(cube * share), tall: Math.round(cube * (0.82 + ((h >> 3) % 4) * 0.04)), lean: h % 17 === 0 };
  }
  /** Which cubes hold a pile of flat boxes: about one in three, spread so they do not line up in columns. */
  isFlat(k, cols) { return (k * 7 + Math.floor(k / cols) * 3) % 3 === 0 && k % 5 !== 0; }

  setCount(n, focusIdx = null) {
    this.n = n;
    this.rebuild(focusIdx);
  }

  rebuild(focusIdx = null) {
    const keep = focusIdx == null ? this.centerIndex() : focusIdx;
    const W = this.scroller.clientWidth;
    if (!W) return;
    this.lastW = W;
    const cols = W < 480 ? 2 : W < 780 ? 3 : W < 1000 ? 4 : 5;
    const unitW = Math.min(W - SIDE * 2, 1180);
    const cube = Math.floor((unitW - UNIT_PAD * 2 - BOARD * (cols - 1)) / cols);
    const inner = cube - IN_PAD * 2, innerH = cube - 10;
    this.host.style.setProperty('--cube', `${cube}px`);
    this.host.style.setProperty('--unitw', `${unitW}px`);
    this.host.style.setProperty('--cols', String(cols));

    // fill the cubes one after the other, left to right, top to bottom
    const cubes = [];
    let cur = null, used = 0, flat = false;
    const spare = new Map();                                   // cube -> free space left over (width for standing boxes, height for flat ones)
    const closeCube = () => { if (cur) spare.set(cur, flat ? innerH - used : inner - used); };
    this.els = new Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const g = this.item(i);
      let d = this.dims(g, cube, flat);
      let need = d.thick + GAP + (d.lean ? Math.round(cube * 0.05) : 0);
      if (!cur || (used + need > (flat ? innerH : inner) && cur.childElementCount > 0)) {
        closeCube();
        flat = this.isFlat(cubes.length, cols);
        cur = el('div', { class: `cube${flat ? ' flat' : ''}` }); cubes.push(cur); used = 0;
        d = this.dims(g, cube, flat); need = d.thick + GAP + (d.lean ? Math.round(cube * 0.05) : 0);
      }
      used += need;
      const [c1, c2] = this.colors(g);
      const sp = el('button', { type: 'button', class: `spine${d.lean ? ' lean' : ''}${flat ? ' flat' : ''}`, 'aria-label': g.title, 'data-tip': g.title, dataset: { i: String(i) } },
        el('span', { class: 'sp-art', 'aria-hidden': 'true', dataset: { pat: String(hash(`${g.id}:art`) % 10) } }),
        el('span', { class: 'sp-yr', text: g.year || '' }),
        el('span', { class: 'sp-title' }, el('span', { text: g.title })),
        el('span', { class: 'sp-tape', 'aria-hidden': 'true' }));
      sp.style.cssText = `${flat ? `height:${d.thick}px;width:${d.wide}px` : `width:${d.thick}px;height:${d.tall}px`};--c1:${c1 || '#7b6cf0'};--c2:${c2 || '#3a2f66'};--ink:${inkFor(c1)};--fs:${flat ? clamp(Math.round(d.thick * 0.5), 10, 16) : clamp(Math.round(d.thick * 0.36), 10, 17)}px`;
      sp.dataset.status = this.status(i);
      sp.dataset.cull = this.cull(i) ? '1' : '';
      this.els[i] = sp;
      cur.append(sp);
    }
    closeCube();
    // a row of cubes is one tier; a block of tiers is one shelf unit. The last tier is topped up with empty cubes.
    const tiers = [];
    for (let k = 0; k < cubes.length; k += cols) {
      const row = cubes.slice(k, k + cols);
      while (row.length < cols) { const e = el('div', { class: 'cube empty-cube', 'aria-hidden': 'true' }); spare.set(e, inner); row.push(e); }
      tiers.push(el('div', { class: 'tier' }, row));
    }
    // the last shelf is a whole unit too: its spare rows are empty cubes
    while (tiers.length && tiers.length % TIERS) {
      const row = [];
      for (let c = 0; c < cols; c++) { const e = el('div', { class: 'cube empty-cube', 'aria-hidden': 'true' }); spare.set(e, inner); row.push(e); }
      tiers.push(el('div', { class: 'tier' }, row));
    }
    // each unit is one shelf. They stand side by side, one screen wide each, with a sticky note for its number.
    const pages = [];
    for (let k = 0; k < tiers.length; k += TIERS) {
      const n = pages.length + 1;
      const note = el('span', { class: 'shelf-note', 'aria-hidden': 'true', style: `--tilt:${[-4, 3, -2, 4, -3][n % 5]}deg` }, el('span', { text: `Shelf ${n}` }));
      pages.push(el('div', { class: 'shelf-page', role: 'group', 'aria-label': `Shelf ${n}` }, el('div', { class: 'unit' }, note, ...tiers.slice(k, k + TIERS))));
    }
    fill(this.scroller, pages);
    // put the odds and ends in the free space, the same ones every time for the same shelf
    const u = Math.max(12, Math.round(cube * 0.085));
    let k = 0;
    for (const [c, room] of spare) {
      const first = c.querySelector('.spine');
      const flatCube = c.classList.contains('flat');
      furnish(c, flatCube, room, u, hash((first?.getAttribute('aria-label') || 'empty') + k++));
    }
    this.built = this.sizeSig();
    this.scrollToIndex(keep, true);
  }

  tierOf(i) { return this.els[i]?.closest('.tier') || null; }

  // ---- the shelves side by side --------------------------------------------------
  pageCount() { return this.scroller.children.length; }
  /** Which shelf is showing (0 is the first). */
  pageIndex() { const w = this.scroller.clientWidth; return w ? clamp(Math.round(this.scroller.scrollLeft / w), 0, Math.max(0, this.pageCount() - 1)) : 0; }
  /** Slide to a shelf. Without `smooth` it jumps. */
  goPage(k, smooth = true) {
    const n = this.pageCount();
    if (!n) return;
    const to = clamp(k, 0, n - 1) * this.scroller.clientWidth;
    if (smooth && !REDUCED.matches) this.scroller.scrollTo({ left: to, behavior: 'smooth' });
    else this.scroller.scrollLeft = to;
    this.syncNav(clamp(k, 0, n - 1));
  }
  /** The next or previous shelf. Past the last one it carries on from the first, and the other way round, like a circle. */
  stepPage(dir) {
    const n = this.pageCount();
    if (n < 2 || this.wrapping) return;
    const k = this.pageIndex() + dir;
    if (k >= 0 && k < n) { this.goPage(k); return; }
    this.wrapPage(dir);
  }
  /**
   * Past the last shelf the first one slides in from the right (and past the first, the last slides in from the left),
   * so the shelves keep moving the way the arrow points instead of rewinding. To do that the shelf that is
   * coming round is moved to the other end of the row for the length of the slide, then put back.
   */
  wrapPage(dir) {
    const sc = this.scroller, pages = [...sc.children], n = pages.length, W = sc.clientWidth;
    if (REDUCED.matches) { this.goPage(dir > 0 ? 0 : n - 1, false); return; }
    const mover = dir > 0 ? pages[0] : pages[n - 1];
    this.wrapping = true;
    sc.style.scrollSnapType = 'none';
    mover.style.order = dir > 0 ? '1' : '-1';
    sc.scrollLeft = dir > 0 ? (n - 2) * W : W;                    // the shelf on screen has not moved
    requestAnimationFrame(() => {
      sc.scrollTo({ left: dir > 0 ? (n - 1) * W : 0, behavior: 'smooth' });
      const start = sc.scrollLeft;
      let last = -1, still = 0, frames = 0;
      const done = () => {
        mover.style.order = '';
        sc.scrollLeft = dir > 0 ? 0 : (n - 1) * W;
        sc.style.scrollSnapType = '';
        this.wrapping = false;
        this.syncNav();
      };
      const watch = () => {                                       // finished when it has stopped moving
        const x = sc.scrollLeft;
        still = x === last ? still + 1 : 0; last = x; frames++;
        if ((x !== start && still >= 6) || frames > 120) done(); else requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
  }
  /** The arrows are shown only when there is more than one shelf, and they never run out. */
  syncNav() {
    this.prevBtn.hidden = this.nextBtn.hidden = this.pageCount() < 2;
  }

  scrollToIndex(i) {
    const idx = clamp(i, 0, Math.max(0, this.n - 1));
    const t = this.tierOf(idx);
    const page = t?.closest('.shelf-page');
    if (!t || !page) { this.scroller.scrollLeft = 0; this.syncNav(0); return; }
    this.scroller.scrollLeft = page.offsetLeft;                // jump to its shelf, then to its row
    const pr = page.getBoundingClientRect(), tr = t.getBoundingClientRect();
    page.scrollTop = Math.max(0, tr.top - pr.top + page.scrollTop - (page.clientHeight - tr.height) / 2);
    this.syncNav(Array.prototype.indexOf.call(this.scroller.children, page));
  }

  /** The game on the shelf nearest the middle of the screen (used when switching views). */
  centerIndex() {
    if (!this.n || !this.els.length) return 0;
    const page = this.scroller.children[this.pageIndex()];
    if (!page) return 0;
    const sr = page.getBoundingClientRect();
    const mid = sr.top + page.clientHeight / 2;
    let best = null, bd = Infinity;
    for (const t of page.querySelectorAll('.tier')) {
      const r = t.getBoundingClientRect();
      const d = Math.abs(r.top + r.height / 2 - mid);
      if (d < bd) { bd = d; best = t; }
    }
    const boxes = best?.querySelectorAll('.spine');
    if (!boxes?.length) return 0;
    return Number(boxes[Math.floor(boxes.length / 2)].dataset.i);
  }

  sizeSig() { let k = ''; for (let i = 0; i < this.n; i++) { const g = this.item(i); k += (g && this.boxSize?.(g) || '-')[0]; } return k; }

  refresh() {
    if (this.built && this.sizeSig() !== this.built) { this.rebuild(); return; }          // a box size was changed: the shelf is laid out again
    for (let i = 0; i < this.els.length; i++) {
      const sp = this.els[i];
      if (!sp) continue;
      sp.dataset.status = this.status(i);
      sp.dataset.cull = this.cull(i) ? '1' : '';
    }
  }
  rebind() { /* colours follow a changed cover on the next rebuild */ }
  unpull() { /* nothing is pulled out any more; kept so older callers do not break */ }
}
