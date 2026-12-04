import { APP_VERSION, SCHEMA_VERSION } from './version.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(c));
  return n;
}

/** Replace a node's children, skipping null/false entries (replaceChildren would print "null"). */
export function fill(node, ...kids) {
  node.replaceChildren(...kids.flat(Infinity).filter((c) => c != null && c !== false));
  return node;
}

export function cmpVer(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

export const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** "3 weeks ago", "14 months ago": how long since an ISO date. */
/** How long ago a video came out: "5 hours ago", "10 days ago", "3 months ago", "2 years ago" (1.49.0). */
export function since(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!t) return '';
  const h = Math.max(0, (now - t) / 36e5), d = h / 24;
  const n = (v, u) => `${v} ${u}${v === 1 ? '' : 's'} ago`;
  if (h < 1) return 'just now';
  if (h < 24) return n(Math.floor(h), 'hour');
  if (d < 30) return n(Math.floor(d), 'day');
  if (d < 365) return n(Math.max(1, Math.floor(d / 30.44)), 'month');
  return n(Math.floor(d / 365.25), 'year');
}

export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!t) return '';
  const days = Math.max(0, Math.round((now - t) / 864e5));
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 730) return `${Math.round(days / 30.4)} months ago`;
  return `${Math.round(days / 365)} years ago`;
}
export const todayISO = () => new Date().toISOString().slice(0, 10);
export const nowISO = () => new Date().toISOString();

export function fmtRange(a, b, unit = '') {
  if (a == null && b == null) return '';
  if (a === b || b == null) return `${a}${unit}`;
  return `${a}–${b}${unit}`;
}

export function playersNum(p) {
  const [a, b] = p;
  return b == null || a === b ? String(a) : `${a}–${b}`;
}
export const playersNoun = (p) => ((p[1] ?? p[0]) === 1 ? ' player' : ' players');

export function playersText(p) {
  const [a, b] = p;
  const n = b == null || a === b ? a : `${a}–${b}`;
  return `${n} ${(b ?? a) === 1 ? 'player' : 'players'}`;
}

export function ytId(url) {
  const m = String(url || '').match(/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/);
  return m ? m[1] : null;
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Cinematic effects (the box flip and shake, and any others like it): on unless switched off here or in the system settings. */
export const fxOn = () => { if (REDUCED.matches) return false; try { return localStorage.getItem('shelf.fx') !== 'off'; } catch { return true; } };
export const setFx = (on) => { try { localStorage.setItem('shelf.fx', on ? 'on' : 'off'); } catch { /* not remembered */ } };

/**
 * Check a data/pack/status file header against this build.
 * Returns { ok, level: 'ok'|'refuse'|'note', message }.
 */
export function checkCompat(h) {
  if (!h || typeof h !== 'object' || !h.file_type) {
    return { ok: false, level: 'refuse', message: 'This file has no version header, so it is not a shelf file.' };
  }
  const [fm, fn] = String(h.schema_version || '0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const [am, an] = SCHEMA_VERSION.split('.').map((n) => parseInt(n, 10) || 0);
  if (fm > am || (fm === am && fn > an)) {
    return { ok: false, level: 'refuse', message: `File format ${h.schema_version} is newer than this app understands (${SCHEMA_VERSION}). Update the app, then restore again.` };
  }
  if (h.min_app_version && cmpVer(h.min_app_version, APP_VERSION) > 0) {
    return { ok: false, level: 'refuse', message: `This file needs app version ${h.min_app_version} or newer. You have ${APP_VERSION}.` };
  }
  if (fm < am || (fm === am && fn < an)) {
    return { ok: true, level: 'note', message: `File format ${h.schema_version} is older than ${SCHEMA_VERSION}; it was upgraded when restored.` };
  }
  return { ok: true, level: 'ok', message: '' };
}

export function toast(msg, ms = 3200, action = null) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const t = el('div', { class: 'toast', role: 'status' }, el('span', { text: msg }));
  if (action) {
    t.classList.add('has-action');
    t.append(el('button', { type: 'button', text: action.label, onclick: () => { action.fn(); t.remove(); } }));
  }
  // a window opened with showModal() sits above the page, and so would hide a toast on the page. A popover is lifted into the same top layer,
  // and showing it again puts it above whatever was opened last.
  try { if (host.showPopover) { if (host.matches(':popover-open')) host.hidePopover(); host.showPopover(); } } catch { /* an older browser: the toast shows on the page */ }
  host.append(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, action ? Math.max(ms, 7000) : ms);
}

/** BoardGameGeek's "Powered by BGG" logo, linked to BGG, as its XML API terms ask (1.46.2). BGG's own file, unchanged;
 *  on dark backgrounds it sits on a light chip so its dark text stays legible. */
export const bggBadge = () => el('a', { class: 'bgg-badge', href: 'https://boardgamegeek.com', target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Powered by BGG: open BoardGameGeek in a new tab' },
  el('img', { src: 'icons/powered-by-bgg.png', alt: 'Powered by BGG', width: 150, height: 44 }));

export function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

export function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * The Light / Medium / Heavy weight filter. The words on a game ("Light to medium", "Medium", "Medium to heavy"...) have their own edges
 * (see WEIGHT_WORDS in detail.js), and a filter must never contradict them: a game labelled "Medium" (up to 3.2) must not turn up under Heavy.
 * So the Heavy band starts where "Medium" ends. The two blended words sit on either side of a border and may go either way.
 */
export const WEIGHT_BANDS = { light: [0, 1.7], medium: [1.7, 3.2], heavy: [3.2, 9] };
