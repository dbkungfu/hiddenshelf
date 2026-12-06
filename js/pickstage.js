// "What should we play?" as a small film (1.54.0).
// The roll: one box spins on the spot under a spotlight like a skater, throwing fire sparks: a blur of covers that
// slows, sharpens into the chosen one and lands right where it then stays (1.55.1), with captions underneath. The reveal: a flash and a boom, the chosen box flies forward into rays of its own colour,
// its name arrives letter by letter, and a fanfare plays. With Cinematic effects off (or the device asking for less
// motion) the reveal is shown straight away, without the spin, the flash or the confetti.
import { el, fxOn } from './util.js';
import { confetti } from './fx.js';
import { sfx } from './sfx.js';

const CAPTIONS = ['Shuffling the shelf…', 'Rolling the dice…', 'And tonight’s game is…'];
const SPIN_MS = 5200;
const EASE = [0.25, 0.45, 0.6, 1];                  // the spin's slow-down; the whooshes follow the same curve
let run = 0;

/** Stop a roll that is still playing (the window was closed): nothing more happens on screen. */
export function stopPick() { run++; }

/**
 * Play the pick inside `stage` (an element in the open dialog). Resolves once the reveal is on screen.
 * opts: { g, pool, coverOf(game) -> Promise<url|null>, meta, fits, onOpen, onAgain, onVeto, onChange }
 */
export async function playPick(stage, opts) {
  const my = ++run;
  const alive = () => my === run && stage.isConnected;
  const cinematic = fxOn() && opts.pool.length > 1;
  stage.closest('dialog')?.style.setProperty('--pk-c1', opts.g.c1 || '#e9b44c');
  stage.classList.remove('rolling', 'boom');
  // one layout from the first spin to the last button (1.55.1): the box spins in the very spot where the cover then
  // stays, and the rest of the reveal arrives around it, so nothing jumps
  const L = layout(stage, opts);
  if (cinematic) {
    await spin(stage, L, opts, alive);
    if (!alive()) return;
  } else {
    L.slot.append(coverButton(opts));
  }
  finish(L, opts, cinematic);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

/** y of a CSS cubic-bezier at time x (0..1), found by bisection on the curve's own parameter. */
function bezier([x1, y1, x2, y2]) {
  const at = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  const solveX = (x) => { let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (at(x1, x2, m) < x) lo = m; else hi = m; } return (lo + hi) / 2; };
  return { y: (x) => at(y1, y2, solveX(x)), at };
}
/** The times (ms) at which each cover passes the front while the ring turns `total` degrees in steps of `step`. */
function passTimes(total, step) {
  const b = bezier(EASE), out = [];
  let k = 1, last = -99;
  for (let i = 1; i <= 400; i++) {
    const x = i / 400, deg = b.y(x) * total;
    while (deg >= k * step) {
      const ms = Math.round(x * SPIN_MS);
      if (ms - last >= 35) { out.push(ms); last = ms; }
      k++;
    }
  }
  return out;
}

/** Fire sparks (1.55.0): hot streaks thrown off the spinning box's edges, many at full speed and fewer as it slows,
 *  falling under gravity and fading; a last burst when it lands. Drawn on a canvas over the scene, blended as light. */
function sparks(scene, box, alive) {
  const cv = el('canvas', { class: 'pk-sparks', 'aria-hidden': 'true' });
  scene.append(cv);
  const ctx = cv.getContext('2d');
  if (!ctx) return { burst() {}, stop() {} };
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const fit = () => { cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  fit();
  const speed = bezier(EASE), t0 = performance.now();
  const rate = (ms) => { const x = Math.min(1, ms / SPIN_MS), dx = 0.01; return Math.max(0, (speed.y(Math.min(1, x + dx)) - speed.y(x)) / dx); };   // spin speed, 0..~5
  const ps = [];
  const spawn = (n, power = 1) => {
    const sr = scene.getBoundingClientRect(), br = box.getBoundingClientRect();
    for (let i = 0; i < n; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const x = br.left - sr.left + br.width / 2 + side * br.width * (0.3 + Math.random() * 0.25);
      const y = br.top - sr.top + br.height * (0.15 + Math.random() * 0.75);
      const sp = (220 + Math.random() * 420) * power;
      ps.push({ x, y, px: x, py: y, vx: side * sp * (0.6 + Math.random() * 0.6), vy: -sp * (0.15 + Math.random() * 0.5), life: 0, max: 0.35 + Math.random() * 0.6,
        hue: 14 + Math.random() * 26, w: 1 + Math.random() * 1.8 });
    }
  };
  let last = t0, carry = 0, running = true, raf = 0;
  const frame = (now) => {
    if (!alive() || !cv.isConnected) { running = false; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const ms = now - t0;
    if (ms < SPIN_MS) { carry += rate(ms) * 55 * dt; const n = Math.floor(carry); carry -= n; if (n) spawn(n); }
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.life += dt;
      if (p.life >= p.max) { ps.splice(i, 1); continue; }
      p.px = p.x; p.py = p.y;
      p.vy += 900 * dt; p.vx *= 1 - 0.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = 1 - p.life / p.max;
      ctx.lineCap = 'round';
      const tx = p.px - p.vx * 0.025, ty = p.py - p.vy * 0.025;
      ctx.strokeStyle = `hsla(${p.hue - 8}, 100%, ${42 + 12 * k}%, ${0.55 * k})`;            // the orange glow
      ctx.lineWidth = p.w * (1.6 + 2 * k);
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.strokeStyle = `hsla(${p.hue + 12}, 100%, ${62 + 20 * k}%, ${k})`;                // the hot core
      ctx.lineWidth = p.w * (0.45 + 0.6 * k);
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
    if (running || ps.length) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return { burst: (n) => spawn(n, 1.4), stop() { running = false; } };
}

/** The reveal's frame: rays, the spot, the cover's place, a line for captions and the kicker, then the rest. */
function layout(stage, { g }) {
  const slot = el('div', { class: 'pk-slot' });
  const line = el('p', { class: 'pk-kicker', 'aria-live': 'polite' });
  const rest = el('div', { class: 'pk-rest' });
  const wrap = el('div', { class: 'pk-reveal' }, el('div', { class: 'pk-rays', 'aria-hidden': 'true' }), slot, line, rest);
  stage.replaceChildren(wrap, el('div', { class: 'pk-flash', 'aria-hidden': 'true' }));
  void g;
  return { wrap, slot, line, rest };
}
const coverImg = (x, coverOf) => { const img = el('img', { alt: '', src: x.ph || '' }); coverOf(x).then((u) => { if (u) img.src = u; }).catch(() => {}); return img; };
const coverButton = ({ g, coverOf, onOpen }) => el('button', { class: 'pk-cover', type: 'button', 'aria-label': `Open ${g.title}`, onclick: onOpen }, coverImg(g, coverOf));

// The skater (1.55.0; calmer and seamless in 1.55.1; real covers at their own shape in 1.55.2): one box spins on the spot, fast at first so it is only a blur of
// covers flicking past, then slower; the blur clears, the last turns show the chosen cover, and it lands in place.
async function spin(stage, L, { g, pool, coverOf, onOpen }, alive) {
  // real box covers only (1.55.2): load and decode them before the spin, so every face is the actual box at its own
  // shape, blurred by the spin, never a placeholder; a game whose cover is slow or missing just sits this one out
  const ready = (x, ms) => Promise.race([
    Promise.resolve(coverOf(x)).then((u) => u && new Promise((ok) => {
      const im = new Image(); im.onload = () => ok({ id: x.id, u, r: im.naturalWidth / im.naturalHeight || 0.8 }); im.onerror = () => ok(null); im.src = u;
    })).catch(() => null),
    wait(ms).then(() => null)]);
  const cands = shuffle(pool.filter((x) => x.id !== g.id)).slice(0, 14);
  L.line.className = 'pk-kicker pk-cap in'; L.line.textContent = CAPTIONS[0];
  const [mine, ...got] = await Promise.all([ready(g, 4000), ...cands.map((x) => ready(x, 1800))]);
  if (!alive()) return;
  const urls = new Map();
  const loaded = got.filter(Boolean); loaded.forEach((c) => urls.set(c.id, c.u));
  if (mine) urls.set(g.id, mine.u);
  const others = cands.filter((x) => urls.has(x.id));
  if (!others.length) others.push(...cands);       // no covers at all: fall back to the placeholders
  const urlOf = (x) => urls.get(x.id) || x.ph || '';
  const ratio = mine ? Math.min(1.6, Math.max(0.55, mine.r)) : 0.8;
  const front = el('img', { alt: '', src: urlOf(others[0] || g) }), back = el('img', { alt: '', src: urlOf(others[1] || g) });
  const card = el('div', { class: 'pk-skater', style: `--pk-r:${ratio}` }, el('div', { class: 'pk-face' }, front), el('div', { class: 'pk-face back' }, back));
  const shadow = el('div', { class: 'pk-shadow', 'aria-hidden': 'true' });
  const rink = el('div', { class: 'pk-rink' }, card, shadow);
  L.slot.append(rink);
  L.wrap.classList.add('spinning');
  stage.classList.add('rolling');
  const fire = sparks(L.wrap, card, alive);
  const turns = 8, total = turns * 360;
  card.animate([{ transform: 'rotateY(0deg)' }, { transform: `rotateY(${-total}deg)` }], { duration: SPIN_MS, easing: `cubic-bezier(${EASE.join(',')})`, fill: 'forwards' });
  // the blur clears as it slows: heavy at full speed, gone for the last turn
  card.animate([
    { filter: 'blur(12px) brightness(1.3) saturate(1.35)' }, { filter: 'blur(9px) brightness(1.2) saturate(1.25)', offset: 0.35 },
    { filter: 'blur(4px) brightness(1.08)', offset: 0.68 }, { filter: 'blur(1px)', offset: 0.86 }, { filter: 'blur(0px)' }], { duration: SPIN_MS, easing: 'linear', fill: 'forwards' });
  // rises on the spin and lands back in its place with a small squash, like a skater touching the ice
  rink.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-12px)', offset: 0.25 }, { transform: 'translateY(-10px)', offset: 0.84 },
    { transform: 'translateY(3px) scale(1.03, 0.95)', offset: 0.95 }, { transform: 'translateY(0) scale(1)' }], { duration: SPIN_MS + 250, easing: 'ease-in-out', fill: 'forwards' });
  shadow.animate([{ transform: 'scale(1)', opacity: 0.35 }, { transform: 'scale(0.72)', opacity: 0.18, offset: 0.25 }, { transform: 'scale(0.76)', opacity: 0.2, offset: 0.84 },
    { transform: 'scale(1.08)', opacity: 0.4, offset: 0.95 }, { transform: 'scale(1)', opacity: 0.35 }], { duration: SPIN_MS + 250, easing: 'ease-in-out', fill: 'forwards' });
  // each half turn the face turned away from you gets the next cover; the last turns show only the chosen one
  const halves = passTimes(total, 180);
  const ease = bezier(EASE); let lock = SPIN_MS * 0.7;
  for (let i = 1; i <= 400; i++) if (ease.y(i / 400) * total >= total - 450) { lock = (i / 400) * SPIN_MS; break; }
  let k = 2;
  halves.forEach((ms, i) => setTimeout(() => {
    if (!alive()) return;
    const face = i % 2 ? front : back;
    face.src = ms >= lock ? urlOf(g) : urlOf(others[k++ % Math.max(1, others.length)] || g);
  }, ms));
  setTimeout(() => { if (alive()) { front.src = urlOf(g); back.src = urlOf(g); } }, lock + 500);
  sfx('spin', { ticks: halves, end: SPIN_MS });
  CAPTIONS.forEach((t, i) => setTimeout(() => {
    if (!alive()) return;
    L.line.className = 'pk-kicker pk-cap';
    void L.line.offsetWidth;                      // restart the caption's fade
    L.line.textContent = t;
    L.line.classList.add(i === CAPTIONS.length - 1 ? 'hold' : 'in');
  }, i * 1650));
  await wait(SPIN_MS + 150);
  if (!alive()) return;
  sfx('impact');
  fire.burst(70);
  fire.stop();
  stage.classList.add('boom');
  // the landed box becomes the cover: it opens the game, and its shadow fades as the light comes up
  card.classList.add('landed');
  card.setAttribute('role', 'button'); card.tabIndex = 0; card.setAttribute('aria-label', `Open ${g.title}`);
  card.addEventListener('click', onOpen);
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } });
  shadow.animate([{ opacity: 0.35 }, { opacity: 0 }], { duration: 600, fill: 'forwards' });
}

function finish(L, { g, meta, fits, onAgain, onVeto, onChange, onOpen }, cinematic) {
  L.wrap.classList.remove('spinning');
  L.wrap.classList.add('shown');
  if (cinematic) L.wrap.classList.add('cine');
  L.line.className = 'pk-kicker';
  L.line.textContent = 'Tonight you play';
  const title = el('h3', { class: 'pk-title', 'aria-label': g.title });
  [...g.title].forEach((ch, i) => title.append(el('span', { 'aria-hidden': 'true', style: `--i:${i}`, text: ch === ' ' ? ' ' : ch })));
  L.rest.replaceChildren(...[title,
    el('p', { class: 'pk-meta', text: meta }),
    el('p', { class: 'pk-fits', text: fits }),
    el('div', { class: 'btns pk-btns' }, ...[
      el('button', { class: 'btn accent', type: 'button', text: 'Let’s play', onclick: onOpen }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Roll again', onclick: onAgain }),
      onVeto ? el('button', { class: 'btn ghost', type: 'button', title: 'Leave this game out for the rest of the evening and roll again', text: 'Not tonight', onclick: onVeto }) : null].filter(Boolean)),
    onChange ? el('button', { class: 'pk-change', type: 'button', text: 'Change choices', onclick: onChange }) : null].filter(Boolean));
  if (cinematic) {
    confetti(L.slot, { count: 130, power: 1.35 });
    setTimeout(() => sfx('fanfare'), 300);
  }
}
