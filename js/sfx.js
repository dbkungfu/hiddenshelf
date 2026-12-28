// Sound effects for the game page, made on the spot with the browser's audio synthesiser, so there are
// no sound files to download. They can be switched off in "Backup, sync and about" or with the M key.
// Browsers only allow sound after a tap or key press; opening a game is one, so that is when they start.
const KEY = 'shelf.sound';
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const setSound = (on) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* not remembered */ } };

let ctx = null, master = null, noise = null;
function audio() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    try { ctx = new C(); } catch { return null; }
    master = ctx.createGain(); master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 1.2);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

/** A burst of filtered noise: a whoosh (long, sweeping) or a tick (short). */
function burst(t, dur, { from, to, q = 1.2, peak = 0.3, type = 'bandpass', attack = 0.02 }) {
  const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + Math.min(attack, dur / 2)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
}
/** A low thump: a sine that falls in pitch, with a little noise on top. */
function thud(t, { peak = 0.8, from = 150, to = 42, dur = 0.32 } = {}) {
  const o = ctx.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  burst(t, 0.14, { from: 900, to: 200, type: 'lowpass', q: 0.7, peak: peak * 0.6, attack: 0.004 });
}

const SOUNDS = {
  // the page spins in, lands with a thump, then rattles for a second and a half (matches the shake)
  open(t) {
    burst(t, 0.95, { from: 260, to: 2600, q: 0.9, peak: 0.34, attack: 0.55 });
    burst(t + 0.55, 0.5, { from: 3200, to: 700, q: 1.4, peak: 0.12, attack: 0.1 });
    const land = t + 1.1;
    thud(land);
    burst(land, 0.2, { from: 4200, to: 1500, q: 1.1, peak: 0.16, attack: 0.004 });          // a flash of glitter as it lands
    const N = 30;
    for (let i = 1; i < N; i++) {
      const k = i / N, amp = Math.pow(1 - k, 1.5), at = land + 0.05 + 1.45 * k;
      burst(at, 0.045, { from: 1400 + Math.random() * 2400, to: 700, q: 3, peak: 0.2 * amp + 0.012, attack: 0.004 });
      if (i % 3 === 0) thud(at, { peak: 0.2 * amp + 0.02, from: 95, to: 55, dur: 0.07 });
    }
  },
  // a band of light wipes the page away: a quiet airy sweep with two soft chimes on top (under half a second)
  close(t) {
    burst(t, 0.42, { from: 1400, to: 5200, q: 0.8, peak: 0.07, attack: 0.2 });
    burst(t + 0.05, 0.4, { from: 6000, to: 9000, type: 'highpass', q: 0.6, peak: 0.03, attack: 0.15 });
    [[2093, 0.08, 0.04], [3136, 0.2, 0.032]].forEach(([hz, at, peak]) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(peak, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.45);
      o.connect(g); g.connect(master); o.start(t + at); o.stop(t + at + 0.5);
    });
  },
  // dice rattling in a cup: ticks at the given times (ms), then a thump when they land at `end`
  roll(t, { ticks = [], end = 1500 } = {}) {
    ticks.forEach((ms, i) => {
      const k = ms / end, at = t + ms / 1000;
      burst(at, 0.05, { from: 1200 + Math.random() * 2600, to: 600, q: 3, peak: 0.16 + 0.1 * k, attack: 0.004 });
      if (i % 2 === 0) thud(at, { peak: 0.12 + 0.12 * k, from: 110, to: 60, dur: 0.06 });
    });
    const land = t + end / 1000;
    thud(land, { peak: 0.75 });
    burst(land, 0.4, { from: 5200, to: 1800, q: 1.1, peak: 0.16, attack: 0.004 });
  },
  // three quick rising notes and a long one, with a little sparkle: something arrived
  fanfare(t) {
    [[523.25, 0, 0.22], [659.25, 0.09, 0.22], [783.99, 0.18, 0.22], [1046.5, 0.3, 0.8]].forEach(([hz, at, dur]) => {
      for (const [type, mult, peak] of [['triangle', 1, 0.2], ['sine', 2, 0.07]]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz * mult;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(peak, t + at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
        o.connect(g); g.connect(master); o.start(t + at); o.stop(t + at + dur + 0.05);
      }
    });
    burst(t + 0.3, 0.7, { from: 7000, to: 3000, type: 'highpass', q: 0.7, peak: 0.07, attack: 0.02 });
  },
  // the rating star falls, hits the cover with a thud and rings a little; `delay` (ms) is how long to wait before it starts
  starDrop(t, delay = 0) {
    const at = t + delay / 1000, hit = at + 0.456;
    burst(at, 0.456, { from: 3400, to: 500, q: 0.9, peak: 0.22, attack: 0.3 });
    thud(hit, { peak: 0.95, from: 125, to: 38, dur: 0.42 });
    burst(hit, 0.12, { from: 3600, to: 1400, q: 1.2, peak: 0.2, attack: 0.003 });
    for (const [hz, peak] of [[1318.5, 0.07], [1976, 0.04]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, hit); g.gain.exponentialRampToValueAtTime(peak, hit + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, hit + 0.7);
      o.connect(g); g.connect(master); o.start(hit); o.stop(hit + 0.75);
    }
  },
  tick(t) { burst(t, 0.05, { from: 2600, to: 1800, q: 3, peak: 0.2, attack: 0.004 }); },
  // What should we play? (1.54.0): a whoosh and a low drone that rise while the ring of covers spins, with a click each
  // time a cover passes the front (`ticks`, ms); `end` (ms) is when the ring stops
  spin(t, { ticks = [], end = 4000 } = {}) {
    const d = end / 1000;
    burst(t, d, { from: 220, to: 3400, q: 0.8, peak: 0.14, attack: d * 0.92 });
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(110, t + d);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(180, t); f.frequency.exponentialRampToValueAtTime(1100, t + d);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + d * 0.85); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.06);
    o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.1);
    ticks.forEach((ms) => burst(t + ms / 1000, 0.04, { from: 2200 + Math.random() * 1400, to: 1400, q: 3, peak: 0.15, attack: 0.003 }));
  },
  // the reveal: a deep cinematic boom with a bright crack and a long low tail
  // the solo banner is planted on the cover (1.58.1; no fall since 1.58.2): a wooden knock, then the cloth flaps open
  bannerPlant(t, delay = 0) {
    const hit = t + delay / 1000;
    thud(hit, { peak: 0.75, from: 190, to: 55, dur: 0.3 });
    burst(hit, 0.06, { from: 1800, to: 900, q: 2.5, peak: 0.22, attack: 0.002 });
    [0.17, 0.29, 0.39].forEach((dt, i) => burst(hit + dt, 0.09, { from: 2400 - i * 300, to: 900, q: 0.9, peak: 0.12 - i * 0.025, attack: 0.01 }));
  },
  // edit lock (1.60.0): a pin lifts in the brass lock (a small metal tick), and the lock springs open (two clicks and a clack)
  tumbler(t) {
    burst(t, 0.035, { from: 4200, to: 2600, q: 4, peak: 0.16, attack: 0.002 });
    burst(t + 0.03, 0.03, { from: 2600, to: 1900, q: 4, peak: 0.07, attack: 0.002 });
  },
  unlock(t) {
    burst(t, 0.04, { from: 3600, to: 2200, q: 3.5, peak: 0.18, attack: 0.002 });
    burst(t + 0.09, 0.04, { from: 3000, to: 1800, q: 3.5, peak: 0.16, attack: 0.002 });
    thud(t + 0.2, { peak: 0.35, from: 240, to: 90, dur: 0.14 });
    burst(t + 0.2, 0.09, { from: 2000, to: 800, q: 1.6, peak: 0.2, attack: 0.003 });
  },
  denied(t) {
    thud(t, { peak: 0.4, from: 130, to: 70, dur: 0.12 });
    thud(t + 0.13, { peak: 0.3, from: 120, to: 65, dur: 0.12 });
  },
  impact(t) {
    thud(t, { peak: 1, from: 92, to: 26, dur: 1.4 });
    burst(t, 1.0, { from: 2800, to: 110, type: 'lowpass', q: 0.6, peak: 0.34, attack: 0.004 });
    burst(t, 0.22, { from: 6400, to: 2400, q: 0.9, peak: 0.17, attack: 0.002 });
  },
};

/** Play one of the sounds above, if sound is on. */
export function sfx(name, arg) {
  if (!soundOn()) return;
  const c = audio();
  if (!c || !SOUNDS[name]) return;
  try { SOUNDS[name](c.currentTime + 0.02, arg); } catch { /* sound is a bonus; never break the page for it */ }
}
