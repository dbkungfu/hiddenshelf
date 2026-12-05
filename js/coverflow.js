// 3D coverflow. Only a small window of cards exists in the page at any time (focus +-4),
// and real images are requested only for the focus and its two neighbours on each side
// (plus a short look-ahead in the direction of travel). Everything else shows the tiny
// colour placeholder that ships inside the data file.
import { clamp, REDUCED } from './util.js';

// colour helpers for the spine and lid
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const shade = (h, f) => hex(rgb(h).map((v) => (f < 1 ? v * f : v + (255 - v) * (f - 1))));
const lum = (h) => { const [r, g, b] = rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

// How thick a box is, as a share of its longest side. Your data has no box sizes, so this is an
// estimate from game weight (heavier games come in deeper boxes). If a game has a `depth` value
// in the data (for example from "box_depth_ratio" in the master file) that wins.
export function depthRatio(g) {
  const w = g.weight || 2;
  let r = 0.15 + 0.045 * (w - 1);          // light games about 0.15, heavy ones about 0.3 of the long side
  if (g.minutes && g.minutes[1] <= 20) r *= 0.8;
  return clamp(g.depth ?? r, 0.11, 0.36);
}

const RADIUS = 4;        // cards kept in the page on each side of the focus
const SHARP = 2;         // cards on each side that get their real image
const LOOKAHEAD = 3;     // extra cards prefetched ahead in the direction of travel

export class Coverflow {
  /**
   * opts: {
   *   stage, rail,
   *   item(i) -> game, status(i) -> string,
   *   resolve(i) -> Promise<url|null>   real image for card i
   *   onChange(i)   focus index changed (also while dragging)
   *   onOpen(i)     tapped the focused card
   * }
   */
  constructor(opts) {
    Object.assign(this, opts);
    this.n = 0;
    this.pos = 0;            // continuous position
    this.target = 0;         // integer we are heading to
    this.els = new Map();    // index -> element
    this.free = [];          // spare boxes waiting to be reused
    this.box = 300;
    this.drag = null;
    this.raf = 0;
    this.lastT = 0;
    this.lastEmitted = -1;
    this.dir = 1;
    this.wheelAcc = 0;
    this.wheelLock = 0;
    this.loadTimer = 0;
    this.settleLoad = false;  // load images once the glide ends
    this.epoch = 0;          // bumps when the list changes so stale loads are ignored
    this.bindInput();
    this.measure();
  }

  // ---- public ---------------------------------------------------------------
  setCount(n, focus = 0) {
    this.n = n;
    this.epoch++;
    for (const el of this.els.values()) this.release(el);
    this.els.clear();
    this.pos = this.target = clamp(focus, 0, Math.max(0, n - 1));
    this.lastEmitted = -1;
    this.sync();
    this.render();
    this.emit();
    this.scheduleLoad(0);
  }

  get index() { return clamp(Math.round(this.target), 0, Math.max(0, this.n - 1)); }

  goTo(i, { jump = false } = {}) {
    if (!this.n) return;
    i = clamp(Math.round(i), 0, this.n - 1);
    this.dir = i >= this.target ? 1 : -1;
    this.target = i;
    if (jump || REDUCED.matches) this.pos = i;
    this.emit();
    this.settleLoad = true;
    this.scheduleLoad(this.drag ? 140 : 90);
    this.kick();
  }
  step(d) { this.goTo(this.target + d); }
  /**
   * For the arrow buttons and arrow keys: past the last game it carries on from the first, and the other way
   * round, like a circle. The row starts just outside the screen on the far side and glides in.
   */
  stepWrap(d) {
    const t = this.target + d;
    if (this.n < 2 || (t >= 0 && t <= this.n - 1)) { this.step(d); return; }
    const to = t < 0 ? this.n - 1 : 0;
    if (!REDUCED.matches) { this.pos = to + (t < 0 ? 2.2 : -2.2); this.sync(); }
    this.goTo(to, { jump: REDUCED.matches });
  }

  refreshCard(i) {
    const el = this.els.get(i);
    if (el) { el.dataset.status = this.status(i); el.dataset.cull = this.cull?.(i) ? '1' : ''; }
  }
  /** A game's cover changed: rebuild its box (shape, placeholder, sharp image). */
  refreshGame(id) {
    this.epoch++;
    for (const [i, el] of this.els) {
      if (this.item(i)?.id !== id) continue;
      this.bindCard(el, i);
    }
    for (const el of this.els.values()) if (el.dataset.loaded === '1' && !el.classList.contains('ready')) el.dataset.loaded = '';
    this.render();
    this.scheduleLoad(0);
  }
  refreshAllCards() { for (const i of this.els.keys()) this.refreshCard(i); }
  reloadImages() { this.epoch++; for (const el of this.els.values()) el.dataset.loaded = ''; this.scheduleLoad(0); }

  measure() {
    const r = this.stage.getBoundingClientRect();
    const phone = r.width < 620;
    // the focused box is zoomed in front of the others, so the base size leaves room for it
    this.box = clamp(Math.min(r.height * 0.79, r.width * (phone ? 0.66 : 0.44)), 140, 680);   // bigger boxes (1.49.5)
    this.stage.style.setProperty('--box', `${this.box}px`);
    const railH = Math.min(r.height, this.box);
    // Centre the focused box in the stage. It is zoomed towards the camera, which sits above, so it
    // would drift downwards; lift the rail by that drift (about 8% of the stage height).
    const railBottom = (r.height + railH) / 2 - r.height * 0.08;
    this.rail.style.height = `${railH}px`;
    this.rail.style.top = `${Math.max(0, railBottom - railH)}px`;
    this.rail.style.bottom = 'auto';
    this.stage.style.setProperty('--floor', `${railBottom}px`);
    this.stage.style.perspective = `${Math.round(this.box * 3)}px`;
    this.stage.style.perspectiveOrigin = '50% -14%';      // camera slightly above, so you see the box lids
    for (const [i, el] of this.els) this.sizeCard(i, el);
    this.render();
  }

  // ---- internals ------------------------------------------------------------
  emit() {
    const i = this.index;
    if (i !== this.lastEmitted) { this.lastEmitted = i; this.onChange?.(i); }
  }

  sizeCard(i, el) {
    const g = this.item(i);
    const a = this.override?.(g)?.aspect || g.aspect || 1;
    const w = a >= 1 ? this.box : this.box * a;
    const h = a >= 1 ? this.box / a : this.box;
    const d = depthRatio(g) * Math.max(w, h);
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    el.style.marginLeft = `${-w / 2}px`;
    el.style.setProperty('--d', `${d.toFixed(1)}px`);
    const face = (sel, W, H, tf) => {
      const f = el.querySelector(sel);
      f.style.width = `${W.toFixed(1)}px`;
      f.style.height = `${H.toFixed(1)}px`;
      f.style.marginLeft = `${(-W / 2).toFixed(1)}px`;
      f.style.marginTop = `${(-H / 2).toFixed(1)}px`;
      f.style.transform = tf;
      return f;
    };
    face('.front', w, h, `translateZ(${(d / 2).toFixed(1)}px)`);
    const size = '100% 100%, auto 100%';      // the cover's own edge strip, no oversized image to draw
    face('.side.right', d, h, `rotateY(90deg) translateZ(${(w / 2).toFixed(1)}px)`).style.backgroundSize = size;
    face('.side.left', d, h, `rotateY(-90deg) translateZ(${(w / 2).toFixed(1)}px)`).style.backgroundSize = size;
    // side title: a long one that would not fit along the box edge is set 30% smaller (1.49.7)
    let fs = clamp(d * 0.42, 9, 24);
    if ((g.title || '').length * fs * 0.62 > h * 0.81) fs *= 0.7;
    for (const t of el.querySelectorAll('.ttl')) t.style.fontSize = `${fs.toFixed(1)}px`;
    face('.top', w, d, `rotateX(90deg) translateZ(${(h / 2).toFixed(1)}px)`);
  }

  /** Build the box structure once. Boxes are reused (see bindCard), never created per scroll step. */
  createCard() {
    const el = document.createElement('div');
    el.className = 'card';
    el.setAttribute('role', 'option');

    // front: the cover, with a soft placeholder until the real image arrives
    const front = document.createElement('div');
    front.className = 'face front';
    const ph = document.createElement('img');
    ph.className = 'ph';
    ph.alt = '';
    ph.decoding = 'async';
    const full = document.createElement('img');
    full.className = 'full';
    full.decoding = 'async';
    full.draggable = false;
    const tag = document.createElement('span');
    tag.className = 'tag';
    const yb = document.createElement('span');
    yb.className = 'ybadge';             // the release year, shown only while sorted by year
    const shadeEl = document.createElement('span');
    shadeEl.className = 'shade';
    const rim = document.createElement('i');
    rim.className = 'rim';
    front.append(ph, full, rim, tag, yb, shadeEl);

    // spine on both sides and the lid
    const mkSide = (cls) => {
      const f = document.createElement('div');
      f.className = `face side ${cls}`;
      const t = document.createElement('span');
      t.className = 'ttl';
      f.append(t);
      return f;
    };
    const top = document.createElement('div');
    top.className = 'face top';
    el.append(front, mkSide('right'), mkSide('left'), top);
    this.rail.append(el);
    return el;
  }

  /** Point a (possibly recycled) box at game number i. */
  bindCard(el, i) {
    const g = this.item(i);
    el.dataset.i = i;
    el.dataset.status = this.status(i);
    el.dataset.cull = this.cull?.(i) ? '1' : '';
    el.dataset.loaded = '';
    el.dataset.glow = '';
    el.dataset.front = '';
    el.classList.remove('ready');
    el.style.visibility = '';
    el.setAttribute('aria-label', g.title);
    const own = this.override?.(g);          // your own cover: its shape and placeholder
    const phSrc = own?.ph || g.ph || '';
    const ph = el.querySelector('.ph');
    ph.src = phSrc;
    const full = el.querySelector('.full');
    full.removeAttribute('src');
    delete full.dataset.src;
    full.alt = g.title;
    el.querySelector('.ybadge').textContent = g.year || '';
    for (const t of el.querySelectorAll('.ttl')) t.textContent = g.title;
    const c1 = own?.c1 || g.c1 || '#e9b44c', c2 = own?.c2 || g.c2 || '#7b6cf0';
    const tint = shade(c2, 0.5);
    el.style.setProperty('--art', `url("${phSrc}")`);
    el.style.setProperty('--tintA', `${tint}66`);
    el.style.setProperty('--tintB', `${shade(c1, 0.42)}99`);
    el.style.setProperty('--tc', lum(tint) > 0.55 ? '#15121d' : '#f6f2ea');
    el.style.setProperty('--lidA', shade(c1, 0.62));
    el.style.setProperty('--lidB', shade(c2, 0.5));
    this.sizeCard(i, el);
  }

  makeCard(i) {
    const el = this.free.pop() || this.createCard();
    this.bindCard(el, i);
    return el;
  }

  release(el) {
    el.style.visibility = 'hidden';
    this.free.push(el);
  }

  sync() {
    const c = clamp(Math.round(this.pos), 0, Math.max(0, this.n - 1));
    for (const [i, el] of this.els) {
      if (Math.abs(i - c) > RADIUS) { this.els.delete(i); this.release(el); }
    }
    for (let i = Math.max(0, c - RADIUS); i <= Math.min(this.n - 1, c + RADIUS); i++) {
      if (!this.els.has(i)) this.els.set(i, this.makeCard(i));
    }
  }

  render() {
    const B = this.box;
    for (const [i, el] of this.els) {
      const d = i - this.pos;
      const a = Math.abs(d);
      const s = Math.sign(d);
      const near = Math.min(a, 1);
      const far = Math.max(a - 1, 0);
      const x = s * (near * B * 0.86 + far * B * 0.3);
      // the focused box comes forward (zoom) and faces straight on; the others sit back and turn away
      const z = -(near * B * 0.3 + far * B * 0.12) + (1 - near) * B * 0.34;
      const ry = -s * near * 56;
      el.style.transform = `translate3d(${x.toFixed(1)}px,0,${z.toFixed(1)}px) rotateY(${ry.toFixed(1)}deg)`;
      el.style.opacity = a <= 2.4 ? '1' : (Math.max(0, 1 - (a - 2.4) / 1.6)).toFixed(2);
      // the glow under a card only matters for the card in front
      if (a < 1.05 || el.dataset.glow === '1') {
        el.style.setProperty('--focus', Math.max(0, 1 - a).toFixed(3));
        el.dataset.glow = a < 1.05 ? '1' : '';
      }
      // these only touch the page when they change, never on every frame
      const front = a < 0.5 ? '1' : '';
      if (el.dataset.front !== front) el.dataset.front = front;
      const side = s < 0 ? 'l' : 'r';                // only the spine facing you is drawn
      if (el.dataset.side !== side) el.dataset.side = side;
      const dim = a < 0.5 ? '0' : a < 1.5 ? '1' : '2';   // three shade levels, so nothing repaints each frame
      if (el.dataset.dim !== dim) el.dataset.dim = dim;
      const lid = a <= 2.2 ? '1' : '';               // far boxes skip the lid
      if (el.dataset.lid !== lid) el.dataset.lid = lid;
      const zi = String(100 - Math.round(a * 10));
      if (el.style.zIndex !== zi) el.style.zIndex = zi;
    }
  }

  kick() {
    if (!this.raf) { this.lastT = performance.now(); this.raf = requestAnimationFrame((t) => this.tick(t)); }
  }

  tick(t) {
    this.raf = 0;
    const dt = Math.min(48, t - this.lastT);
    this.lastT = t;
    if (!this.drag) {
      const diff = this.target - this.pos;
      if (Math.abs(diff) < 0.004) this.pos = this.target;
      else this.pos += diff * (1 - Math.exp(-dt / 82));
    }
    this.sync();
    this.render();
    if (this.drag || this.pos !== this.target) this.kick();
    else if (this.settleLoad) { this.settleLoad = false; this.scheduleLoad(0); }
  }

  scheduleLoad(delay) {
    clearTimeout(this.loadTimer);
    this.loadTimer = setTimeout(() => this.loadWindow(), delay);
  }

  loadWindow() {
    if (!this.stage.offsetParent) return;          // hidden (the wall is showing): nothing to load
    const epoch = this.epoch;
    const c = this.index;
    const order = [c];
    for (let k = 1; k <= SHARP; k++) order.push(c + this.dir * k, c - this.dir * k);
    for (let k = 0; k < LOOKAHEAD; k++) order.push(c + this.dir * (SHARP + 1 + k));
    for (const i of order) {
      if (i < 0 || i >= this.n) continue;
      const el = this.els.get(i);
      const near = Math.abs(i - c) <= SHARP;
      if (near && el && el.dataset.loaded === '1') continue;
      if (near && el) el.dataset.loaded = '1';
      this.resolve(i).then((url) => {
        if (!url || epoch !== this.epoch) return;
        const live = this.els.get(i);
        if (!live || !near) return;      // look-ahead only warms the cache
        const full = live.querySelector('.full');
        if (full.dataset.src === url) return;
        full.dataset.src = url;
        full.onload = () => live.classList.add('ready');
        full.src = url;
        live.style.setProperty('--art', `url("${url}")`);
      }).catch(() => { if (el) el.dataset.loaded = ''; });
    }
  }

  // ---- input ----------------------------------------------------------------
  bindInput() {
    const st = this.stage;
    st.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e));
    st.addEventListener('wheel', (e) => {
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      this.wheelAcc += d;
      const now = performance.now();
      if (Math.abs(this.wheelAcc) >= 48 && now > this.wheelLock) {
        this.step(Math.sign(this.wheelAcc));
        this.wheelAcc = 0;
        this.wheelLock = now + 85;
      }
    }, { passive: false });
    new ResizeObserver(() => this.measure()).observe(st);
  }

  down(e) {
    if (e.button > 0 || e.target.closest('button.navbtn')) return;
    this.drag = { x: e.clientX, pos: this.pos, moved: false, v: 0, lx: e.clientX, lt: performance.now(), card: e.target.closest('.card') };
  }

  /** Drop the press in progress (a press-and-hold opened a menu instead). */
  cancelPress() { this.drag = null; this.stage.classList.remove('dragging'); }

  move(e) {
    const d = this.drag;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) > 7) { d.moved = true; this.stage.classList.add('dragging'); }
    if (!d.moved) return;
    const now = performance.now();
    const per = this.box * 0.4;
    const next = clamp(d.pos - dx / per, 0, this.n - 1);
    const dtt = Math.max(1, now - d.lt);
    d.v = 0.8 * d.v + 0.2 * (-(e.clientX - d.lx) / per / dtt);
    d.lx = e.clientX; d.lt = now;
    this.pos = next;
    this.dir = d.v >= 0 ? 1 : -1;
    const c = clamp(Math.round(next), 0, this.n - 1);
    if (c !== this.lastEmitted) { this.target = c; this.emit(); this.settleLoad = true; this.scheduleLoad(160); }
    this.kick();
  }

  up() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.stage.classList.remove('dragging');
    if (!d.moved) {
      const card = d.card;
      if (card) {
        const i = Number(card.dataset.i);
        if (i === this.index) this.onOpen?.(i); else this.goTo(i);
      }
      return;
    }
    const proj = this.pos + clamp(d.v * 190, -6, 6);
    this.goTo(proj);
    this.kick();
  }
}
