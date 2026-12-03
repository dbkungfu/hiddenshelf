// Wall of games: a flat grid of covers. Built to stay fast with any number of games:
//  - only the rows on screen (plus one above and below) exist in the page, and the tiles are
//    reused as you scroll, never created and destroyed per scroll step;
//  - every tile shows the tiny blurred placeholder at once, and the real cover is requested only
//    for the rows you can see, and only once scrolling has paused (a fling loads nothing);
//  - nothing is animated per frame: scrolling is the browser's own.
import { clamp } from './util.js';

const GAP = 14;
const PAD = 16;
const META_H = 80;          // title, players and time, and year under the cover

export class Wall {
  /**
   * opts: { host, item(i) -> game, status(i), cull(i), selected(i) -> bool, meta(game) -> string,
   *   resolve(i) -> Promise<url|null>, override(game) -> {ph}|null, letters() -> [[letter, firstIndex]],
   *   onOpen(i, artEl), onToggle(i) }
   */
  constructor(opts) {
    Object.assign(this, opts);
    this.scroller = this.host.querySelector('.wall-scroll');
    this.sizer = this.host.querySelector('.wall-sizer');
    this.railEl = this.host.querySelector('.wall-rail');
    this.n = 0;
    this.cols = 2; this.tileW = 150; this.rowH = 220;
    this.els = new Map();        // index -> tile
    this.free = [];
    this.epoch = 0;
    this.loadTimer = 0;
    this.raf = 0;
    this.activeLetter = '';
    this.railItems = [];
    this.scroller.addEventListener('scroll', () => this.onScroll(), { passive: true });
    new ResizeObserver(() => this.measure()).observe(this.scroller);
    this.scroller.addEventListener('click', (e) => this.onClick(e));
    this.scroller.addEventListener('keydown', (e) => this.onKey(e));
    this.bindRail();
  }

  get visible() { return this.scroller.clientWidth > 0; }

  // ---- layout -----------------------------------------------------------------
  measure() {
    const W = this.scroller.clientWidth;
    if (!W) return;
    const inner = W - PAD * 2 - 34;                     // room on the right for the letter rail
    const minTile = W < 620 ? 104 : 156;
    this.cols = Math.max(2, Math.floor((inner + GAP) / (minTile + GAP)));
    this.tileW = (inner - GAP * (this.cols - 1)) / this.cols;
    this.rowH = this.tileW + META_H + GAP;
    this.host.style.setProperty('--tw', `${this.tileW.toFixed(1)}px`);
    this.host.style.setProperty('--meta', `${META_H}px`);
    this.sizer.style.height = `${Math.ceil(this.n / this.cols) * this.rowH + PAD * 2}px`;
    for (const [i, el] of this.els) this.place(i, el);
    this.update();
    this.scheduleLoad(60);
  }

  place(i, el) {
    const row = Math.floor(i / this.cols), col = i % this.cols;
    el.style.transform = `translate(${(PAD + col * (this.tileW + GAP)).toFixed(1)}px, ${(PAD + row * this.rowH).toFixed(1)}px)`;
  }

  rowTop(i) { return Math.floor(i / this.cols) * this.rowH; }

  /** Index of a tile near the middle of the screen (used when switching back to the carousel). */
  centerIndex() {
    if (!this.n) return 0;
    const row = Math.floor((this.scroller.scrollTop + this.scroller.clientHeight / 2 - PAD) / this.rowH);
    return clamp(row * this.cols + Math.floor(this.cols / 2), 0, this.n - 1);
  }

  // ---- public -----------------------------------------------------------------
  setCount(n, focusIdx = null) {
    this.n = n;
    this.epoch++;
    for (const el of this.els.values()) this.release(el);
    this.els.clear();
    this.measure();
    const H = this.scroller.clientHeight;
    this.scroller.scrollTop = focusIdx == null ? 0 : Math.max(0, this.rowTop(focusIdx) - (H - this.rowH) / 2);
    this.update();
    this.renderRail();
    this.scheduleLoad(0);
  }

  scrollToIndex(i) {
    const H = this.scroller.clientHeight;
    this.scroller.scrollTop = Math.max(0, this.rowTop(i) - (H - this.rowH) / 2);
  }

  /** A game's cover changed: rebuild its tile. */
  rebind(id) {
    this.epoch++;
    for (const [i, el] of this.els) if (this.item(i)?.id === id) this.bindTile(el, i);
    for (const el of this.els.values()) if (!el.classList.contains('ready')) el.dataset.loaded = '';
    this.scheduleLoad(0);
  }

  /** Status, cull flag or selection changed: update the tiles that are showing. */
  refresh() {
    for (const [i, el] of this.els) this.mark(el, i);
  }

  // ---- tiles ------------------------------------------------------------------
  create() {
    const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
    const tile = mk('div', 'tile');
    tile.tabIndex = 0;
    tile.setAttribute('role', 'button');
    const art = mk('div', 'art');
    const ph = mk('img', 'ph'); ph.alt = ''; ph.decoding = 'async'; ph.draggable = false;
    const full = mk('img', 'full'); full.alt = ''; full.decoding = 'async'; full.draggable = false;
    const num = mk('span', 'num');
    const tag = mk('span', 'tag');
    const yb = mk('span', 'ybadge');
    const rate = mk('span', 'rate');
    const check = mk('button', 'check'); check.type = 'button'; check.setAttribute('aria-label', 'Select');
    check.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    art.append(ph, full, num, tag, yb, rate, check);
    const meta = mk('div', 'tmeta');
    const title = mk('b'); const info = mk('small'); const yr = mk('i', 'yr');
    const part = (name) => {
      const sp = mk('span', `mi ${name === 'players' ? 'mp' : 'mt'}`);
      const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      sv.setAttribute('aria-hidden', 'true');
      const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      u.setAttribute('href', `#i-${name === 'players' ? 'players' : 'clock'}`);
      sv.append(u); sp.append(sv, mk('i'));
      return sp;
    };
    info.append(part('players'), part('time'), mk('span', 'none'));
    meta.append(title, info, yr);
    tile.append(art, meta);
    this.sizer.append(tile);
    return tile;
  }

  bindTile(el, i) {
    const g = this.item(i);
    el.dataset.i = i;
    el.dataset.loaded = '';
    el.classList.remove('ready');
    el.style.visibility = '';
    const own = this.override?.(g);
    el.querySelector('.ph').src = own?.ph || g.ph || '';
    const full = el.querySelector('.full');
    full.removeAttribute('src');
    delete full.dataset.src;
    el.querySelector('.num').textContent = String(i + 1).padStart(2, '0');
    el.querySelector('b').textContent = g.title;
    const mt = this.meta(g);
    const mp = el.querySelector('.mp'), mtm = el.querySelector('.mt');
    mp.hidden = !mt.p; mp.lastChild.textContent = mt.p;
    mtm.hidden = !mt.t; mtm.lastChild.textContent = mt.t;
    el.querySelector('.none').textContent = mt.none;
    el.querySelector('.yr').textContent = g.year || '';
    el.querySelector('.ybadge').textContent = g.year || '';
    el.setAttribute('aria-label', g.title);
    this.mark(el, i);
    this.place(i, el);
  }

  mark(el, i) {
    el.dataset.status = this.status(i);
    el.dataset.cull = this.cull(i) ? '1' : '';
    const stars = this.rating?.(i) || 0;                      // your own rating, a small badge on the cover
    el.dataset.rated = stars ? '1' : '';
    const rb = el.querySelector('.rate');
    if (rb) rb.textContent = stars ? `★ ${stars}` : '';
    const sel = this.selected(i);
    el.dataset.sel = sel ? '1' : '';
    el.setAttribute('aria-pressed', String(sel));
  }

  release(el) {
    el.style.visibility = 'hidden';
    this.free.push(el);
  }

  update() {
    if (!this.visible) return;
    const top = this.scroller.scrollTop, H = this.scroller.clientHeight;
    const rows = Math.ceil(this.n / this.cols);
    const r0 = Math.max(0, Math.floor((top - PAD) / this.rowH) - 1);
    const r1 = Math.min(rows - 1, Math.floor((top + H - PAD) / this.rowH) + 1);
    const lo = r0 * this.cols, hi = Math.min(this.n - 1, (r1 + 1) * this.cols - 1);
    for (const [i, el] of this.els) if (i < lo || i > hi) { this.els.delete(i); this.release(el); }
    for (let i = lo; i <= hi; i++) {
      if (this.els.has(i)) continue;
      const el = this.free.pop() || this.create();
      this.bindTile(el, i);
      this.els.set(i, el);
    }
  }

  onScroll() {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.update(); this.trackLetter(); });
    this.scheduleLoad(130);          // load covers only once the scrolling pauses
  }

  // ---- covers -----------------------------------------------------------------
  scheduleLoad(delay) {
    clearTimeout(this.loadTimer);
    this.loadTimer = setTimeout(() => this.loadVisible(), delay);
  }

  loadVisible() {
    if (!this.visible) return;
    const top = this.scroller.scrollTop, H = this.scroller.clientHeight;
    const r0 = Math.max(0, Math.floor((top - PAD) / this.rowH));
    const r1 = Math.floor((top + H - PAD) / this.rowH);
    const epoch = this.epoch;
    for (let i = r0 * this.cols; i <= Math.min(this.n - 1, (r1 + 1) * this.cols - 1); i++) {
      const el = this.els.get(i);
      if (!el || el.dataset.loaded === '1') continue;
      el.dataset.loaded = '1';
      this.resolve(i).then((url) => {
        if (!url || epoch !== this.epoch || this.els.get(i) !== el || el.dataset.i !== String(i)) return;
        const full = el.querySelector('.full');
        if (full.dataset.src === url) return;
        full.dataset.src = url;
        full.onload = () => { if (el.dataset.i === String(i)) el.classList.add('ready'); };
        full.src = url;
      }).catch(() => { el.dataset.loaded = ''; });
    }
  }

  // ---- input ------------------------------------------------------------------
  onClick(e) {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    const i = Number(tile.dataset.i);
    if (e.target.closest('.check') || this.selecting) this.onToggle(i);
    else this.onOpen(i, tile.querySelector('.art'));
  }

  onKey(e) {
    const tile = e.target.closest?.('.tile');
    if (!tile || e.target.closest('.check')) return;
    const i = Number(tile.dataset.i);
    if (e.key === 'Enter') { e.preventDefault(); this.selecting ? this.onToggle(i) : this.onOpen(i, tile.querySelector('.art')); }
    else if (e.key === ' ') { e.preventDefault(); this.onToggle(i); }
  }

  // ---- A to Z rail ------------------------------------------------------------
  renderRail() {
    const rail = this.railEl;
    rail.replaceChildren();
    this.railItems = [];
    const all = this.letters?.() || [];
    this.railEl.hidden = all.length < 2;
    if (this.railEl.hidden) return;
    const H = Math.max(120, this.scroller.clientHeight - 24);
    const step = Math.ceil(all.length / Math.max(1, Math.floor(H / 17)));       // thin out if they would not fit
    for (let k = 0; k < all.length; k += step) {
      const [L, idx] = all[k];
      const s = document.createElement('span');
      s.textContent = L;
      this.railItems.push({ L, idx, s });
      rail.append(s);
    }
    this.activeLetter = '';
    this.trackLetter();
  }

  trackLetter() {
    if (!this.railItems.length) return;
    const top = this.scroller.scrollTop;
    let cur = this.railItems[0];
    for (const it of this.railItems) if (this.rowTop(it.idx) <= top + this.rowH * 0.6) cur = it; else break;
    if (cur.L !== this.activeLetter) {
      this.activeLetter = cur.L;
      for (const it of this.railItems) it.s.classList.toggle('on', it === cur);
    }
  }

  bindRail() {
    const jump = (e) => {
      if (!this.railItems.length) return;
      const r = this.railEl.getBoundingClientRect();
      const k = clamp(Math.floor(((e.clientY - r.top) / r.height) * this.railItems.length), 0, this.railItems.length - 1);
      this.scroller.scrollTop = this.rowTop(this.railItems[k].idx);
    };
    let down = false;
    this.railEl.addEventListener('pointerdown', (e) => { down = true; this.railEl.setPointerCapture(e.pointerId); jump(e); });
    this.railEl.addEventListener('pointermove', (e) => { if (down) jump(e); });
    this.railEl.addEventListener('pointerup', () => { down = false; });
    this.railEl.addEventListener('pointercancel', () => { down = false; });
  }
}
