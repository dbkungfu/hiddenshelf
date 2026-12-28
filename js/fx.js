// Small visual effects shared by several screens. They all respect the Cinematic effects switch.
import { fxOn } from './util.js';

const COLORS = ['#e9b44c', '#e0617a', '#7b6cf0', '#4fc3a1', '#f3efe7', '#59a5e8', '#f08a4b'];

/**
 * A burst of confetti from a point on the screen (or from the middle of an element).
 * Inside an open dialog it is added to the dialog, because a dialog sits above everything else.
 */
export function confetti(from, { count = 70, power = 1 } = {}) {
  if (!fxOn()) return;
  let x, y, host = document.body;
  if (from instanceof Element) {
    const r = from.getBoundingClientRect();
    x = r.left + r.width / 2; y = r.top + r.height / 2;
    host = from.closest('dialog[open]') || document.body;
  } else { x = from.x; y = from.y; host = document.querySelector('dialog[open]') || document.body; }
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  host.append(box);
  let longest = 0;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    const w = 5 + Math.random() * 6, h = 8 + Math.random() * 8;
    p.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${COLORS[i % COLORS.length]};border-radius:${Math.random() < 0.3 ? '50%' : '1px'}`;
    box.append(p);
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, sp = (160 + Math.random() * 360) * power;
    const dx = Math.cos(ang) * sp, up = Math.sin(ang) * sp, fall = 260 + Math.random() * 320;
    const dur = 1100 + Math.random() * 900, spin = (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720);
    longest = Math.max(longest, dur);
    p.animate([
      { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
      { transform: `translate(${dx * 0.55}px, ${up * 0.6}px) rotate(${spin * 0.4}deg)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(.3,0,.8,.5)' },
      { transform: `translate(${dx}px, ${up * 0.6 + fall}px) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: dur, easing: 'cubic-bezier(.1,.6,.4,1)', fill: 'forwards' });
  }
  setTimeout(() => box.remove(), longest + 100);
}

// ---- a card that lands on the screen: the game page, and the Trophy Shelf's video window -------------------------
export const FLIP_MS = 1100, SHAKE_MS = 1500;
/** `card` (.card-flip) starts face down at the place and size of `src`, turns over on its way to the middle, flashes, and
 *  rattles as if dropped on a table. Returns false when Cinematic effects are off, so nothing moved. */
export function flipOpen(card, flash, src) {
  card.getAnimations().forEach((a) => a.cancel());
  card.classList.remove('flipping');
  flash.getAnimations().forEach((a) => a.cancel());
  if (!fxOn()) return false;
  const total = FLIP_MS + SHAKE_MS, f = FLIP_MS / total, P = 'perspective(1800px)';
  let from = `translate(0px, 40px) ${P} rotateY(-180deg) scale(.82, .82)`, hold = 0.18;
  const r = src?.getBoundingClientRect?.();
  if (r && r.width && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight) {
    const c = card.getBoundingClientRect();                       // the page's own place (no animation is running yet)
    const sx = r.left + r.width / 2 - (c.left + c.width / 2), sy = r.top + r.height / 2 - (c.top + c.height / 2);
    const kx = Math.max(0.04, Math.min(0.6, r.width / c.width)), ky = Math.max(0.04, Math.min(0.6, r.height / c.height));   // the page starts as wide and tall as the game it comes from
    from = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) ${P} rotateY(-180deg) scale(${kx.toFixed(3)}, ${ky.toFixed(3)})`;
    hold = 0.06;
  }
  const frames = [
    { offset: 0, transform: from, easing: 'linear' },
    { offset: f * hold, transform: from, easing: 'cubic-bezier(.4,.02,.2,1)' },
    { offset: f * 0.86, transform: `translate(0px, -6px) ${P} rotateY(5deg) scale(1.015, 1.015)`, easing: 'ease-in-out' },
    { offset: f, transform: `translate(0px, 0px) ${P} rotateY(0deg) scale(1, 1)` },
  ];
  const N = 30;
  for (let i = 1; i <= N; i++) {
    const t = i / N, amp = Math.pow(1 - t, 1.5), sgn = i % 2 ? 1 : -1;
    frames.push({ offset: f + (1 - f) * t, transform: i === N ? `translate(0px, 0px) ${P} rotate(0deg)` : `translate(${(sgn * 5 * amp).toFixed(2)}px, ${(-Math.abs(sgn * 1.8 * amp)).toFixed(2)}px) ${P} rotate(${(-sgn * 0.7 * amp).toFixed(3)}deg)` });
  }
  card.classList.add('flipping');
  const run = card.animate(frames, { duration: total, easing: 'linear', fill: 'none' });
  const done = () => card.classList.remove('flipping');
  run.addEventListener('finish', done); run.addEventListener('cancel', done);
  flash.animate([{ opacity: 0 }, { opacity: 0, offset: f * 0.9 }, { opacity: 0.4, offset: f + 0.015 }, { opacity: 0 }], { duration: total * 0.4, easing: 'ease-out' });
  return true;
}

// ---- the game page closes with a sweep of gold light ------------------------------------------------------------
let liveSweep = [];                                             // the loose light elements, so a reopen can clear them at once
let liveDust = null;                                            // the dust canvas, which is left to finish when the sweep itself is cleared
const MASK_KEYS = ['maskImage', 'webkitMaskImage', 'maskRepeat', 'webkitMaskRepeat', 'maskSize', 'webkitMaskSize', 'maskPosition', 'webkitMaskPosition'];

/** Take the sweep off again: the mask on the page and the light on top of it. `hard` also stops the dust (a page opening over it). */
export function unsweep(el, hard = false) {
  if (el) for (const k of MASK_KEYS) el.style[k] = '';
  liveSweep.forEach((n) => n.remove());
  liveSweep = [];
  if (hard && liveDust) { liveDust.stop(); liveDust = null; }
}

/** CSS cubic-bezier(x1, y1, x2, y2) as a table, so we can ask "at what time has the sweep reached this fraction?" */
function easeTable(x1, y1, x2, y2) {
  const N = 160, T = [];
  const b = (a, c, t) => 3 * a * (1 - t) * (1 - t) * t + 3 * c * (1 - t) * t * t + t * t * t;
  for (let i = 0; i <= N; i++) { const t = i / N; T.push([b(x1, x2, t), b(y1, y2, t)]); }       // [time, progress]
  return (y) => {                                                                                // progress 0..1 -> time 0..1
    if (y <= 0) return 0;
    if (y >= 1) return 1;
    for (let i = 1; i <= N; i++) if (T[i][1] >= y) { const [t0, y0] = T[i - 1], [t1, y1b] = T[i]; return t0 + ((y - y0) / (y1b - y0 || 1)) * (t1 - t0); }
    return 1;
  };
}

/**
 * The element (the game page) is wiped away by a soft band of warm light that sweeps across it, left to right, like the wipe
 * at the end of a scene. The page is cut away behind the band (a mask that slides along), a thin gold line with a faint halo
 * rides the edge of the cut, and a small glow lingers where the band leaves. Only the page and two light elements move.
 * `ms` is the whole length; `host` and `dustHost` are where the light and the dust go (inside a window opened with showModal,
 * which would otherwise cover them). Returns { clear } to take it all off again.
 */
export function lightSweep(el, { ms = 800, host = el.closest('.detail') || document.body, dustHost = document.body } = {}) {
  if (!fxOn()) return { clear() {} };
  const R = el.getBoundingClientRect();
  if (R.width < 40 || R.height < 40) return { clear() {} };
  const H0 = host.getBoundingClientRect();
  const clear = () => unsweep(el);
  const dur = ms * 0.88, ease = 'cubic-bezier(.45,.05,.3,1)';
  // the cut: the page is opaque ahead of the band and gone behind it; the mask image is two and a half pages wide and slides across
  const cut = 'linear-gradient(100deg, transparent 44%, #000 56%)';
  if (CSS.supports('mask-size', '1%') || CSS.supports('-webkit-mask-size', '1%')) {
    for (const k of ['maskImage', 'webkitMaskImage']) el.style[k] = cut;
    for (const k of ['maskRepeat', 'webkitMaskRepeat']) el.style[k] = 'no-repeat';
    for (const k of ['maskSize', 'webkitMaskSize']) el.style[k] = '250% 100%';
    for (const k of ['maskPosition', 'webkitMaskPosition']) el.style[k] = '100% 0';
    el.animate([{ maskPosition: '100% 0', webkitMaskPosition: '100% 0' }, { maskPosition: '0% 0', webkitMaskPosition: '0% 0' }], { duration: dur, easing: ease, fill: 'forwards' });
  } else {
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing: ease, fill: 'forwards' });         // no mask support: it just fades
  }
  // the light: sits exactly on the edge of the cut (same size, same angle, same slide), clipped to the page's shape
  const light = document.createElement('i');
  light.className = 'sweep-light';
  light.setAttribute('aria-hidden', 'true');
  light.style.cssText = `left:${R.left - H0.left}px;top:${R.top - H0.top}px;width:${R.width}px;height:${R.height}px;border-radius:${getComputedStyle(el).borderRadius};` +
    'background-image:linear-gradient(100deg, transparent 44%, rgba(255,196,100,.3) 47.5%, rgba(255,243,208,.98) 50%, rgba(255,196,100,.3) 52.5%, transparent 56%),' +
    'linear-gradient(100deg, transparent 38%, rgba(255,210,130,.12) 50%, transparent 62%);background-size:250% 100%;background-repeat:no-repeat;background-position:100% 0';
  host.append(light);
  light.animate([{ backgroundPosition: '100% 0' }, { backgroundPosition: '0% 0' }], { duration: dur, easing: ease, fill: 'forwards' });
  // a small glow where the band leaves the page, which lingers and fades
  const glow = document.createElement('i');
  glow.className = 'sweep-glow';
  glow.setAttribute('aria-hidden', 'true');
  glow.style.cssText = `left:${R.right - H0.left - 110}px;top:${R.top - H0.top + R.height * 0.5 - 110}px`;
  host.append(glow);
  glow.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 0.85, transform: 'scale(1)', offset: 0.45 }, { opacity: 0, transform: 'scale(1.25)' }], { duration: ms * 0.7, delay: ms * 0.38, easing: 'ease-out', fill: 'both' });
  liveSweep = [light, glow];

  // the star dust: gold specks lift off the part of the page that is going, each at the moment the band passes it
  try {
    const W = R.width, H = R.height, when = easeTable(0.45, 0.05, 0.3, 1);
    const palette = ['#fff6d8', '#fff6d8', '#ffe9a3', '#ffd36b', '#ffd36b', '#f5b942', '#ffffff'];
    const count = Math.max(1200, Math.min(5200, Math.round((W * H) / 190)));
    const specks = [];
    for (let i = 0; i < count; i++) {
      const lx = Math.random() * W, ly = Math.random() * H;
      // the band is at lx = 1.25 W - a - 0.177 (ly - H/2) when the mask has slid a = 1.5 W * (1 - progress); invert that for this point
      const prog = 1 - (1.25 * W - lx - 0.177 * (ly - H / 2)) / (1.5 * W);
      const glint = Math.random() < 0.035;
      specks.push({ c: Math.floor(Math.random() * palette.length), x: R.left + lx, y: R.top + ly,
        birth: when(1 - (1 - prog)) * dur + (Math.random() - 0.5) * 60 - 40, life: 650 + Math.random() * 600,
        dx: 8 + Math.random() * 70, dy: -(25 + Math.random() * 95) + (Math.random() - 0.5) * 30,       // drifts on in the direction of the band, and up
        size: glint ? 2 + Math.random() * 1.5 : 1 + Math.random() * 1.3, glint, ph: Math.random() * 6.28, rate: 0.006 + Math.random() * 0.01, wob: 2 + Math.random() * 5 });
    }
    specks.sort((a, b) => a.c - b.c);                                                  // same colour next to each other: fewer fill style changes
    const W2 = innerWidth, H2 = innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cv = document.createElement('canvas');
    cv.className = 'sweep-dust';
    cv.setAttribute('aria-hidden', 'true');
    cv.width = Math.round(W2 * dpr); cv.height = Math.round(H2 * dpr);
    const g = cv.getContext('2d');
    if (g) {
      dustHost.append(cv);
      let alive = true;
      const stop = () => { if (!alive) return; alive = false; cv.remove(); if (liveDust && liveDust.cv === cv) liveDust = null; };
      liveDust = { cv, stop };
      const t0 = performance.now(), end = dur + 1300;
      setTimeout(stop, end + 1500);
      const frame = (now) => {
        if (!alive) return;
        const t = now - t0;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, W2, H2);
        g.globalCompositeOperation = 'lighter';
        let last = -1, any = false;
        for (const p of specks) {
          const age = t - p.birth;
          if (age < 0) { any = true; continue; }
          if (age > p.life) continue;
          any = true;
          const u = age / p.life, k = 1 - (1 - u) * (1 - u);
          const a = Math.pow(1 - u, 1.3) * Math.min(1, age / 60) * (0.55 + 0.45 * Math.sin(p.ph + age * p.rate * 6));
          if (a < 0.02) continue;
          const px = p.x + p.dx * k + Math.sin(p.ph + age * 0.002) * p.wob * u, py = p.y + p.dy * k + Math.cos(p.ph + age * 0.0017) * p.wob * u;
          const sz = p.size * (1 + 1.0 * Math.exp(-age / 140));                           // a brief sparkle as it comes away
          if (p.c !== last) { g.fillStyle = palette[p.c]; last = p.c; }
          g.globalAlpha = a;
          if (p.glint) {
            g.beginPath(); g.arc(px, py, sz, 0, 6.2832); g.fill();
            g.globalAlpha = a * 0.12; g.beginPath(); g.arc(px, py, sz * 1.9, 0, 6.2832); g.fill();
          } else g.fillRect(px - sz / 2, py - sz / 2, sz, sz);
        }
        g.globalAlpha = 1;
        if (any && t < end + 600) requestAnimationFrame(frame); else stop();
      };
      requestAnimationFrame(frame);
    }
  } catch { /* the sweep works without the dust */ }
  return { clear };
}
