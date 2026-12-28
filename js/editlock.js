// Edit lock (1.60.0): turning editing on needs 3 words, tapped in any order from a 5 x 5 grid of words
// (5 animals, superheroes, fruits, Greek myths and sports, from words.json). The helper (serve.py) keeps the lock in its
// data folder as lock.json and checks the words, so it holds on every device; this file is only the screen for it.
// An unlocked device gets a pass (kept in localStorage, sent as X-Edit-Pass), good for 30 days or until editing is
// turned off again. Without the helper (a hosted copy) there is no lock: editing works as it did before.
import { el, toast } from './util.js';
import { sfx } from './sfx.js';

const PASS = 'shelf.editPass';
const getPass = () => { try { return localStorage.getItem(PASS) || ''; } catch { return ''; } };
const setPass = (p) => { try { if (p) localStorage.setItem(PASS, p); else localStorage.removeItem(PASS); } catch { /* not kept */ } };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

/** Headers for a request that changes something on the helper: adds this device's pass. */
export function editHeaders(h = {}) { const p = getPass(); return p ? { ...h, 'X-Edit-Pass': p } : h; }
/** Call with every response from a change: a 423 means the lock is on and this device has no good pass. */
export function noteResponse(r) {
  if (r?.status === 423) { setPass(''); window.dispatchEvent(new CustomEvent('shelf:locked')); }
  return r;
}

async function state(fresh = false) {
  const r = await fetch(`api/lock${fresh ? '?fresh=1' : ''}`, { cache: 'no-store', headers: editHeaders(), signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error('no lock');
  return r.json();
}
async function post(body) {
  const r = await fetch('api/lock', { method: 'POST', cache: 'no-store', headers: editHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, ...j };
}

/** Is there a lock, as far as the helper says. null: no helper to ask. */
export async function lockInfo() { try { const s = await state(); return { set: !!s.set, valid: s.set ? !!s.valid : true }; } catch { return null; } }

/** Before editing is turned on. true: go ahead; false: the person closed it; null: no helper, so no lock to ask about. */
export async function requestEdit() {
  let s;
  try { s = await state(); } catch { return null; }
  if (s.set && s.valid) return true;
  if (!s.set) {
    const words = await pick({ title: 'Lock editing', sub: 'Choose 3 words you will remember. From now on you tap them, in any order, to turn editing on.', grid: s.grid, button: 'Set lock', mode: 'setup',
      submit: (w) => post({ action: 'setup', words: w, grid: s.grid }) });
    return !!words;
  }
  return !!(await pick({ title: 'Unlock editing', sub: 'Tap your 3 words, in any order.', grid: s.grid, button: 'Unlock', wait: s.wait, forgot: true, auto: true,
    submit: (w) => post({ action: 'unlock', words: w }) }));
}

/** Editing was turned off: this device's pass is given back, so the words are needed next time. */
export async function lockEdit() {
  if (!getPass()) return;
  try { await post({ action: 'lock' }); } catch { /* the pass runs out by itself */ }
  setPass('');
}

/** About, Edit lock: change the 3 words (the current ones first). */
export async function changeWords() {
  let s;
  try { s = await state(true); } catch { toast('The edit lock needs the helper (start.bat, run.bat or your home server).'); return; }
  if (!s.set) { toast('Editing has no lock yet. It is set up the first time you turn editing on.'); return; }
  const old = await pick({ title: 'Change your words', sub: 'First tap your current 3 words, in any order.', grid: s.grid, button: 'Next', wait: s.wait, forgot: true, step: '1 of 2', auto: true,
    submit: (w) => post({ action: 'unlock', words: w }), quiet: true });
  if (!old) return;
  await pick({ title: 'Choose 3 new words', sub: 'These new words replace the old ones. Other devices will need the new words to edit.', grid: s.fresh, button: 'Save words', mode: 'setup', step: '2 of 2',
    submit: (w) => post({ action: 'change', old, words: w, grid: s.fresh }) });
}

// ---- the lock screen -------------------------------------------------------------------------------------------
const LOCK_SVG = `<svg viewBox="0 0 126 142" aria-hidden="true">
  <defs><linearGradient id="lkBrass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe2a0"/><stop offset=".45" stop-color="#e2a948"/><stop offset="1" stop-color="#8f5d1c"/></linearGradient>
  <linearGradient id="lkSteel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6d6878"/><stop offset=".5" stop-color="#d9d4e2"/><stop offset="1" stop-color="#5d5868"/></linearGradient></defs>
  <path class="lk-shackle" d="M33 66 V40 a30 30 0 0 1 60 0 V66" fill="none" stroke="url(#lkSteel)" stroke-width="11" stroke-linecap="round"/>
  <rect x="12" y="58" width="102" height="80" rx="16" fill="url(#lkBrass)"/>
  <rect x="12" y="58" width="102" height="80" rx="16" fill="none" stroke="rgba(80,45,5,.55)" stroke-width="2"/>
  <rect x="20" y="66" width="86" height="64" rx="11" fill="none" stroke="rgba(255,240,200,.35)" stroke-width="1.5"/>
  <rect x="31" y="72" width="64" height="26" rx="6" fill="#2a1a08"/>
  <rect class="lk-pin" x="38" y="80" width="10" height="16" rx="3"/><rect class="lk-pin" x="58" y="80" width="10" height="16" rx="3"/><rect class="lk-pin" x="78" y="80" width="10" height="16" rx="3"/>
  <circle cx="63" cy="110" r="7" fill="#2a1a08"/><path d="M59 112 L67 112 L65.5 126 L60.5 126 Z" fill="#2a1a08"/></svg>`;

const label = (w) => w;     // cities keep their capital letter from words.json; tiles show capitals anyway

/**
 * Show the grid and let the person pick 3 words. submit(words) → {ok, error, wait}. Resolves with the words once
 * submit says ok, or null if the person closes it. mode 'setup' shows the chosen words again before closing.
 * auto: no button; the words are checked as soon as the third one is picked (unlocking, 1.60.0).
 */
function pick({ title, sub, grid, button, submit, wait = 0, forgot = false, mode = '', step = '', quiet = false, auto = false }) {
  return new Promise((resolve) => {
    const chosen = [];
    let busy = false, waitTimer = 0, done = false;
    const dlg = el('dialog', { class: 'lk-dlg', 'aria-labelledby': 'lkTitle' });
    const crest = el('div', { class: 'lk-crest' }); crest.innerHTML = LOCK_SVG;
    const pins = [...crest.querySelectorAll('.lk-pin')];
    const subEl = el('p', { class: 'lk-sub', text: sub });
    const slots = [0, 1, 2].map(() => el('div', { class: 'lk-slot', text: '·' }));
    const go = el('button', { class: 'lk-go', type: 'button', text: button, disabled: true, hidden: auto });
    const msg = el('div', { class: 'lk-msg', role: 'status', 'aria-live': 'polite' });
    const tiles = grid.map((w) => el('button', { class: 'lk-tile', type: 'button', text: label(w), 'aria-pressed': 'false' }));
    const card = el('div', { class: 'lk-card' },
      el('button', { class: 'lk-close', type: 'button', 'aria-label': 'Close', onclick: () => finish(null) }, '✕'),
      step ? el('div', { class: 'lk-step', text: `Step ${step}` }) : null,
      crest,
      el('h2', { id: 'lkTitle', text: title }), subEl,
      el('div', { class: 'lk-grid' }, tiles),
      el('div', { class: 'lk-foot' }, el('div', { class: 'lk-picked' }, slots), go),
      msg,
      forgot ? el('p', { class: 'lk-note' }, 'Forgot them? On the computer that runs the helper, delete ', el('code', { text: 'lock.json' }), ' in its data folder.') : null);
    dlg.append(card);

    const paint = () => {
      tiles.forEach((t, i) => {
        const on = chosen.includes(i);
        t.classList.toggle('on', on); t.setAttribute('aria-pressed', String(on));
        t.classList.toggle('dim', chosen.length === 3 && !on);
      });
      slots.forEach((s, k) => { const i = chosen[k]; s.textContent = i === undefined ? '·' : label(grid[i]); s.classList.toggle('full', i !== undefined); });
      pins.forEach((p, k) => p.classList.toggle('up', k < chosen.length));
      go.disabled = chosen.length !== 3 || busy || waitTimer > 0;
    };
    const countdown = (secs) => {
      clearInterval(waitTimer); waitTimer = 0;
      if (!secs) return;
      let left = secs;
      const show = () => { msg.className = 'lk-msg bad'; msg.replaceChildren('Too many wrong tries. Try again in ', el('b', { text: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` }), '.'); };
      show();
      waitTimer = setInterval(() => { left -= 1; if (left <= 0) { clearInterval(waitTimer); waitTimer = 0; msg.replaceChildren(); msg.className = 'lk-msg'; paint(); if (auto && chosen.length === 3) send(); } else show(); }, 1000);
      paint();
    };
    const finish = (val) => {
      if (done) return;
      done = true; clearInterval(waitTimer);
      dlg.close(); dlg.remove();
      resolve(val);
    };
    tiles.forEach((t, i) => t.addEventListener('click', () => {
      if (busy) return;
      const k = chosen.indexOf(i);
      if (k >= 0) chosen.splice(k, 1);
      else if (chosen.length < 3) { chosen.push(i); sfx('tumbler'); }
      if (msg.classList.contains('bad') && !waitTimer) { msg.replaceChildren(); msg.className = 'lk-msg'; }
      paint();
      if (auto && chosen.length === 3 && !waitTimer) setTimeout(send, REDUCED.matches ? 60 : 320);   // let the third pin lift first
    }));
    go.addEventListener('click', () => send());
    async function send() {
      if (busy || done || chosen.length !== 3 || waitTimer) return;
      const words = chosen.map((i) => grid[i]);
      busy = true; paint(); go.textContent = 'Checking…';
      if (auto) { subEl.dataset.was = subEl.textContent; subEl.textContent = 'Checking…'; }
      let r;
      try { r = await submit(words); } catch { r = { ok: false, error: 'Could not reach the helper. Is it still running?' }; }
      busy = false; go.textContent = button;
      if (auto && subEl.dataset.was) subEl.textContent = subEl.dataset.was;
      if (r.ok) {
        if (r.pass) setPass(r.pass);
        card.classList.add('open');
        sfx('unlock');
        if (mode === 'setup') {
          subEl.textContent = 'Locked. Remember these 3 words; you will need them to edit, on any device.';
          card.querySelector('.lk-grid').replaceWith(el('div', { class: 'lk-remember' }, words.map((w) => el('span', { text: label(w) }))));
          card.querySelector('.lk-foot').replaceChildren(el('button', { class: 'lk-go', type: 'button', text: 'I will remember them', onclick: () => finish(words) }));
          msg.replaceChildren(); card.querySelector('.lk-note')?.remove();
          card.querySelector('.lk-foot .lk-go').focus();
        } else if (quiet) finish(words);
        else setTimeout(() => finish(words), REDUCED.matches ? 150 : 750);
        return;
      }
      sfx('denied');
      if (!REDUCED.matches) { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); }
      chosen.length = 0;
      msg.className = 'lk-msg bad'; msg.textContent = r.error || 'That did not work.';
      if (r.wait) countdown(r.wait); else paint();
    }
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    document.body.append(dlg);
    dlg.showModal();
    paint();
    if (wait) countdown(wait);
    tiles[0]?.focus();
  });
}
