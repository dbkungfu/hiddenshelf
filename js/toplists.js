// The Trophy Shelf (1.62.0): top 10s, rankings and best-of lists from your YouTube channels, on one page,
// one year at a time (1.62.1). The helper (toplists.py) searches the channels, spots the lists, works out topics and years
// from the titles and merges a series into one entry; this file only draws it. Since 1.63.0 it is a view inside the app,
// like the carousel, wall and spines: main.js keeps the header, and lends its drop-down menus and search box. Anyone can browse and play. Searching,
// favourites and hiding are saved on the helper for every device, so they need editing to be allowed.
import { $, debounce, el, fill, fxOn, norm, since, toast } from './util.js';
import { flipOpen, FLIP_MS, lightSweep, unsweep } from './fx.js';
import { sfx } from './sfx.js';
import { icon as sprite } from './icons.js';
import { editHeaders, noteResponse } from './editlock.js';
import { isSimple, onMode } from './mode.js';

const TOPICS = [['year', 'Best of the year'], ['alltime', 'All-time'], ['ranking', 'Rankings'], ['solo', 'Solo'], ['two', '2 players'], ['coop', 'Co-op'], ['family', 'Family & party'],
  ['strategy', 'Strategy'], ['gems', 'Hidden gems'], ['worst', 'Worst & culls'], ['beginner', 'Beginner'], ['anticipated', 'Most anticipated'], ['monthly', 'Monthly']];
const MORE = [['type', 'By game type'], ['small', 'Small, quick or budget'], ['theme', 'By theme'], ['extras', 'Expansions & extras']];
/** Lists on a page: whole rows, and on a computer as many as fit under the filters. */
const perPage = () => (innerWidth >= 1200 ? (innerHeight >= 1000 ? 15 : 10) : 12);
const PLAYER = 'https://www.youtube-nocookie.com';
const VANISH_MS = 1000;                                          // as long as a game page takes to be wiped away
const SEEN = 'shelf.topsSeen', WATCHED = 'shelf.topsWatched', PROGRESS = 'shelf.topsProgress', YEAR = 'shelf.topsYear';

let deps = null, D = null, lastSeen = 0, timer = 0;
const st = { topic: 'all', channel: '', year: 0, unseen: false, q: '', page: 1 };

const api = async (body) => {
  const r = noteResponse(await fetch('api/toplists', body
    ? { method: 'POST', cache: 'no-store', headers: editHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) } : { cache: 'no-store' }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `That did not work (${r.status}).`);
  return j;
};
const fmtLen = (s) => { const m = Math.round(s / 60), h = Math.floor(m / 60); return !s ? '' : m < 60 ? `${Math.max(1, m)} min` : `${h} hr${m % 60 ? ` ${m % 60} min` : ''}`; };
const thumb = (id) => el('img', { src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
const idsOf = (it) => (it.parts || [it]).map((p) => p.id);
const isNew = (it) => lastSeen > 0 && it.added * 1000 > lastSeen && Date.now() - Date.parse(it.when) < 60 * 864e5;

// ---- watched videos (1.62.4) ----
// A video is watched once 20 seconds or less are left, or when you say so. Watching never asks for the 3 words (1.65.1):
// the tick is kept on this device at once and goes to the helper, for every device; if that fails it is sent again next time.
const LEFT = 20;
export const waitingTicks = () => readW();                      // for Export everything
const readW = () => { try { return JSON.parse(localStorage.getItem(WATCHED)) || {}; } catch { return {}; } };       // {id: when it was watched (1 before 1.65.0), 0 not watched}, only what the helper does not know yet
const writeW = (w) => { try { if (Object.keys(w).length) localStorage.setItem(WATCHED, JSON.stringify(w)); else localStorage.removeItem(WATCHED); } catch { /* storage blocked */ } };
// Started, not finished (1.66.0): {id: [seconds in, when]}, kept here until the helper has it, like the ticks.
const START = 10;                                               // a video counts as started after this many seconds
export const waitingProgress = () => readP();
const readP = () => { try { return JSON.parse(localStorage.getItem(PROGRESS)) || {}; } catch { return {}; } };
const writeP = (w) => { try { if (Object.keys(w).length) localStorage.setItem(PROGRESS, JSON.stringify(w)); else localStorage.removeItem(PROGRESS); } catch { /* storage blocked */ } };
function markPos(p, pos) {
  p.pos = Math.floor(pos); p.at = Math.floor(Date.now() / 1000);
  writeP({ ...readP(), [p.id]: [p.pos, p.at] });
}
async function pushProgress() {
  const w = readP();
  if (!Object.keys(w).length) return;
  try { await api({ progress: w }); } catch { return; }
  const now = readP();
  for (const i of Object.keys(w)) if (now[i]?.[1] === w[i][1]) delete now[i];
  writeP(now);
}
const partsOf = (it) => it.parts || [it];
const seenN = (it) => partsOf(it).filter((p) => p.seen).length;
const allSeen = (it) => seenN(it) === partsOf(it).length;
function applyLocal() { const w = readW(); for (const it of D.items) for (const p of partsOf(it)) if (p.id in w) { p.seen = !!w[p.id]; p.at = w[p.id] > 1e9 ? w[p.id] : p.at || 5e8; }
  const g = readP();
  for (const it of D.items) for (const p of partsOf(it)) if (!p.seen && g[p.id] && g[p.id][1] >= (p.at || 0)) [p.pos, p.at] = g[p.id];
}
async function pushWatched() {
  const w = readW(), ids = Object.keys(w).slice(0, 300);
  if (!ids.length) return;
  try { await api({ watched: ids.filter((i) => w[i]), unwatched: ids.filter((i) => !w[i]), at: Object.fromEntries(ids.filter((i) => w[i] > 1e9).map((i) => [i, w[i]])) }); } catch { return; }      // stays here for next time
  const now = readW();
  for (const i of ids) if (now[i] === w[i]) delete now[i];
  writeW(now);
}
function markSeen(ps, on) {
  const w = readW(), now = Math.floor(Date.now() / 1000);
  for (const p of ps) { p.seen = on; p.at = now; p.pos = 0; w[p.id] = on ? now : 0; }
  const g = readP();
  for (const p of ps) delete g[p.id];
  writeP(g);
  writeW(w); pushWatched();
}
/** History (1.65.0): the videos watched last, newest first, finished or not. Each part of a series counts by itself. */
const HISTORY = 10;
const history = () => D.items.filter(inChannel).flatMap((it) => partsOf(it).filter((p) => p.seen || p.pos).map((p) => ({ it, p }))).sort((a, b) => b.p.at - a.p.at).slice(0, HISTORY);
let tickN = 0;
/** A raised green tick, lit from the top left (1.64.3; a coin before that). */
function tick(pop = false) {
  const s = el('span', { class: `tp-tick${pop ? ' pop' : ''}`, role: 'img', 'aria-label': 'Watched', title: 'Watched' }), k = `tpk${++tickN}`;
  s.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="${k}g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#5ff0a8"/><stop offset="1" stop-color="#17b46d"/></linearGradient>
    <filter id="${k}f" x="-20%" y="-20%" width="140%" height="150%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="1.5" result="b"/><feSpecularLighting in="b" surfaceScale="4" specularConstant=".75" specularExponent="18" lighting-color="#fff" result="s"><feDistantLight azimuth="235" elevation="42"/></feSpecularLighting><feComposite in="s" in2="SourceAlpha" operator="in" result="s"/>
    <feOffset in="SourceAlpha" dx="-1" dy="-1.4" result="o"/><feGaussianBlur in="o" stdDeviation="1" result="o"/><feComposite in="SourceAlpha" in2="o" operator="out" result="e"/><feFlood flood-color="#064a2c" flood-opacity=".85"/><feComposite in2="e" operator="in" result="e"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="e"/><feMergeNode in="s"/></feMerge></filter></defs>
    <path d="M9 26.5L19.5 37 40 13" fill="none" stroke="url(#${k}g)" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" filter="url(#${k}f)"/></svg>`;
  return s;
}
const popped = new Set();                                       // lists that were just finished: their tick lands with a bounce, once

/** Run a change, asking for editing first if the shelf is view only. */
async function change(body) {
  if (!(await deps.allowEdit())) return null;
  try { return await api(body); } catch (e) { toast(e.message); return null; }
}

// What changes the lists (adding, removing, years, searching) is there only while editing is allowed (1.64.1): data-edit hides it, and
// the Year menu is drawn again.
onMode(() => { if (D && isOpen()) paint(); });

// ---- opening and closing the view ----
let shownAt = 0, size = 0;
const page = () => $('#tops');
export const isOpen = () => !page().hidden;
/** d: { allowEdit, openPop, chevron, onChange } from main.js. */
export function openTops(d) {
  deps = d;
  if (isOpen()) return;
  if (!shownAt) {
    lastSeen = Number(localStorage.getItem(SEEN)) || 0;
    st.year = Number(localStorage.getItem(YEAR)) || 0;         // the year chosen last time on this device
    try { localStorage.setItem(SEEN, String(Date.now())); } catch { /* storage blocked */ }
    addEventListener('resize', debounce(() => {                // another number fits: stay with the list that was first on the page
      if (!D || !isOpen() || perPage() === size) return;
      st.page = Math.floor((st.page - 1) * size / perPage()) + 1; paint();
    }, 150));
    fill($('#tpList'), el('p', { class: 'tp-note', text: 'Loading the lists…' }));
  }
  shownAt = Date.now();
  $('#app').dataset.tops = '1';
  page().hidden = false; $('#tpChips').hidden = false;
  deps.onChange();
  page().focus({ preventScroll: true });
  if (D) paint();
  load();
}
export function closeTops() {
  if (!isOpen()) return;
  clearTimeout(timer);
  page().hidden = true; $('#tpChips').hidden = true;
  delete $('#app').dataset.tops;
  st.q = '';
  deps.onChange();
}
/** The app's search box, while this view is open: finds lists by title or channel, in every year. */
export function searchTops(q) { st.q = norm(q); st.page = 1; if (D) paint(); }
/** Left and Right turn the page. */
export function stepTops(by) { const b = page().querySelector(by < 0 ? '.tp-prev' : '.tp-next'); if (b && !b.disabled) b.click(); }

async function load() {
  try { D = await api(); } catch (e) { fill($('#tpList'), el('p', { class: 'tp-note', text: `Could not read the lists: ${e.message}` })); return; }
  applyLocal();
  paint();
  job(D.job);
  pushWatched(); pushProgress();
}

// ---- the search running on the helper ----
function job(j) {
  const box = $('#tpJob');
  clearTimeout(timer);
  if (!box || !isOpen()) return;
  if (!j?.running) {
    if (Date.now() / 1000 - (j?.ended || 0) > 3600) { box.replaceChildren(); return; }          // old news
    fill(box, j?.error ? el('p', { class: 'bad', text: j.error }) : j?.failed?.length ? el('p', { text: `Could not read ${j.failed.length === 1 ? j.failed[0] : `${j.failed.length} channels (${j.failed.slice(0, 4).join(', ')}${j.failed.length > 4 ? '…' : ''})`} this time.` }) : null);
    return;
  }
  const pc = j.total ? Math.round(100 * j.done / j.total) : 0;
  const what = j.phase === 'dates' ? `Checking dates, ${j.done} of ${j.total}` : `${j.year ? `Looking for ${j.year}: ` : 'Searching '}${j.now || 'your channels'}, ${Math.min(j.done + 1, j.total)} of ${j.total}`;
  fill(box, el('p', { text: `${what}.${D?.items.length ? ' You can keep browsing.' : ' You can go back to your games; the search carries on.'}` }), el('div', { class: 'tp-bar' }, el('i', { style: `width:${pc}%` })));
  timer = setTimeout(async () => {
    let n = null;
    try { n = (await (await fetch('api/toplists?status=1', { cache: 'no-store' })).json()).job; } catch { /* ask again */ }
    if (n && !n.running) {
      if (D) D.job = n;
      await load();
      if (!n.error) {
        toast(n.year ? (D.items.some((i) => i.year === n.year) ? `The lists of ${n.year} are ready` : `No lists found for ${n.year}`) : n.added ? `${n.added} new video${n.added > 1 ? 's' : ''} found` : 'No new lists this time');
        if (n.year) reveal(n.year);
      }
    } else job(n || j);
  }, 1500);
}

function reveal(year) {
  st.channel = ''; st.unseen = false;
  setYear(year);
  page().scrollTo({ top: 0 });
}
function setYear(y) {
  st.year = y; st.page = 1;
  if (anyYear(st.topic) || st.topic !== 'all' && !D.items.some((i) => inTopic(i, st.topic) && inYear(i, y))) st.topic = 'all';
  try { localStorage.setItem(YEAR, String(y)); } catch { /* storage blocked */ }
  paint();
}
async function start(body) { const r = await change(body); if (r?.job) { D.job = r.job; paint(); job(r.job); } }

// ---- the filters: the app's own chips, in the row where the shelf's filters are ----
/** "Another year..." in the Year list. */
function askYear() {
  const now = new Date().getFullYear();
  const y = el('input', { type: 'text', inputmode: 'numeric', maxlength: 4, placeholder: 'Like 2019', 'aria-label': 'Year', autocomplete: 'off' });
  const dlg = el('dialog', { class: 'sheet', 'aria-labelledby': 'tpYearT' });
  const form = el('form', { class: 'tp-find' }, y, el('button', { class: 'btn accent', type: 'submit', text: 'Find lists' }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = Number(y.value.trim());
    if (!(n >= 2006 && n <= now)) { toast(`Type a year from 2006 to ${now}.`); y.focus(); return; }
    dlg.close();
    if (searched(n)) reveal(n); else start({ year: n });
  });
  dlg.append(el('div', { class: 'sheet-head' }, el('h2', { id: 'tpYearT', text: 'Find another year' }), el('button', { class: 'close inline', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, sprite('close'))),
    el('div', { class: 'sheet-body' }, el('p', { class: 'muted', style: 'margin:0', text: 'Your YouTube channels are searched for that year\u2019s lists. It takes a few minutes, once; after that the year stays in the list.' }), form));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal(); y.focus();
}

const anyYear = (t) => t === 'fav' || t === 'new' || t === 'hist';
/** The years that can be chosen: those with lists, newest first. */
const years = () => D.years.filter((y) => D.items.some((i) => i.year === y));
/** The year on show: the one chosen last, or the newest. */
const yearNow = () => { const ys = years(); return ys.includes(st.year) ? st.year : ys[0] || D.years[0]; };
/** Was this year searched? A video added by hand can bring a year that was not (1.64.0). */
const searched = (y) => D.extra_years.includes(y) || y > new Date().getUTCFullYear() - 3;
/** Lists looking ahead to next year belong to the newest year. */
const inYear = (it, y) => it.year === y || (it.year > D.years[0] && y === D.years[0]);
const inTopic = (it, t) => (t === 'all' ? !it.topics.includes('monthly') && !it.topics.includes('anticipated') : t === 'fav' ? it.fav : t === 'hist' ? partsOf(it).some((p) => p.seen || p.pos) : t === 'new' ? isNew(it) : it.topics.includes(t));
const inChannel = (it) => !st.channel || it.handle === st.channel;

const LABEL = new Map([['all', 'All'], ['fav', 'Favourites'], ['new', 'New'], ['hist', 'History'], ...TOPICS, ...MORE]);
const setTopic = (t) => { st.topic = t; st.page = 1; if (t === 'hist') st.unseen = false; paint(); };

function chips() {
  const host = $('#tpChips'), at = host.querySelector('.chips-main')?.scrollLeft || 0;
  const pool = D.items.filter((i) => inChannel(i) && (!st.unseen || !allSeen(i))), y = yearNow();
  const n = (t) => pool.filter((i) => inTopic(i, t) && (anyYear(t) || inYear(i, y))).length;
  const pill = (ic, name, value, on, items) => el('button', { type: 'button', class: 'chip pill', 'aria-haspopup': 'menu', 'aria-pressed': String(on), 'data-tip': name, 'aria-label': `${name}: ${value}. Change`, onclick: (e) => deps.openPop(e.currentTarget, name, items) },
    sprite(ic), el('span', { class: 'lab', text: `${name}: ` }), el('span', { text: value }), deps.chevron());
  const quick = (id, ic) => (n(id) || st.topic === id ? el('button', { type: 'button', class: 'chip', 'aria-pressed': String(st.topic === id), 'aria-label': LABEL.get(id), 'data-tip': LABEL.get(id), onclick: () => setTopic(st.topic === id ? 'all' : id) },
    sprite(ic), el('span', { class: 'lab', text: LABEL.get(id) }), id === 'fav' || id === 'new' ? el('span', { text: String(n(id)) }) : null) : null);
  const names = [...new Map(D.items.map((i) => [i.handle, i.channel]))].sort((a, b) => a[1].localeCompare(b[1]));
  const topics = ['all', ...TOPICS.map(([id]) => id), ...MORE.map(([id]) => id)].filter((id) => id === 'all' || id === st.topic || n(id));
  const dirty = st.topic !== 'all' || st.channel || st.unseen;
  fill(host, el('div', { class: 'chips-main' },
    pill('calendar', 'Year', String(y), false, [...years().map((v) => ({ text: String(v), checked: v === y, onpick: () => setYear(v) })), ...(isSimple() ? [] : [{ text: 'Another year\u2026', role: 'menuitem', onpick: askYear }])]),
    pill('all', 'Topic', anyYear(st.topic) ? 'All' : LABEL.get(st.topic), !anyYear(st.topic) && st.topic !== 'all', topics.map((id) => ({ text: `${LABEL.get(id)}  ${n(id)}`, checked: id === st.topic, onpick: () => setTopic(id) }))),
    pill('screen', 'Channel', names.find(([h]) => h === st.channel)?.[1] || 'Any', !!st.channel, [['', 'Any'], ...names].map(([h, c]) => ({ text: c, checked: h === st.channel, onpick: () => { st.channel = h; st.page = 1; paint(); } }))),
    quick('fav', 'star') || el('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', 'aria-label': 'Favourites', 'data-tip': 'Favourites', onclick: () => setTopic('fav') }, sprite('star'), el('span', { class: 'lab', text: 'Favourites' })),
    el('button', { type: 'button', class: 'chip', 'aria-pressed': String(st.unseen), 'aria-label': 'Not watched', 'data-tip': 'Not watched', onclick: () => { st.unseen = !st.unseen; if (st.topic === 'hist') st.topic = 'all'; st.page = 1; paint(); } }, sprite('unseen'), el('span', { class: 'lab', text: 'Not watched' })),
    el('button', { type: 'button', class: 'chip', 'aria-pressed': String(st.topic === 'hist'), 'aria-label': 'History', 'data-tip': 'The last videos you watched', onclick: () => setTopic(st.topic === 'hist' ? 'all' : 'hist') }, sprite('clock'), el('span', { class: 'lab', text: 'History' })),
    quick('new', 'calendar'), quick('solo', 'solo'), quick('coop', 'coop'),
    el('button', { type: 'button', class: 'chip', 'data-edit': '1', 'aria-label': 'Add a video', 'data-tip': 'Add a video', onclick: askVideo }, sprite('plus'), el('span', { text: 'Add video' })),
    dirty ? el('button', { type: 'button', class: 'chip clear', 'aria-label': 'Clear all filters', 'data-tip': 'Clear all filters', onclick: () => { st.channel = ''; st.unseen = false; setTopic('all'); } }, el('span', { text: 'Clear' })) : null));
  const m = host.querySelector('.chips-main');
  const fade = () => { m.classList.toggle('more-right', m.scrollLeft + m.clientWidth < m.scrollWidth - 2); m.classList.toggle('more-left', m.scrollLeft > 2); };
  m.addEventListener('scroll', fade, { passive: true });
  m.scrollLeft = at; fade();
}

// ---- the shelves ----
function paint() {
  const list = $('#tpList');
  if (!D || !list) return;
  if (!D.items.length && !D.scanned_at) {
    $('#tpChips').replaceChildren(el('div', { class: 'chips-main' }));
    fill(list, el('section', { class: 'tp-first' },
      el('h3', { text: 'No lists yet' }),
      el('p', { text: 'Find the top 10s, rankings and best-of lists of the last 3 years from the channels on your list. The first search takes a few minutes; after that it looks for new ones about once a week.' }),
      D.job?.running ? null : el('button', { class: 'btn accent', type: 'button', text: 'Search my channels', onclick: () => start({ scan: true }) })));
    return;
  }
  chips();
  // one shelf: the chosen year, or every year for favourites and new ones, which should never be out of sight
  const y = yearNow(), across = anyYear(st.topic);
  const words = st.q.split(/\s+/).filter(Boolean);
  const pool = words.length ? D.items.filter((i) => { const t = norm(`${i.title} ${i.channel}`); return words.every((w) => t.includes(w)); })
    : D.items.filter((i) => inChannel(i) && inTopic(i, st.topic) && (across || inYear(i, y)) && (!st.unseen || !allSeen(i)));
  const cap = words.length ? 'Lists found' : st.topic === 'all' ? `Top lists of ${y}` : across ? LABEL.get(st.topic) : `${LABEL.get(st.topic)}, ${y}`;
  const hist = !words.length && st.topic === 'hist' ? history() : null;
  fill(list, hist?.length ? el('section', {},
    el('div', { class: 'tp-top', id: 'tpTop', tabindex: '-1' }, el('h2', { text: 'History' }), el('span', { class: 'tp-count', text: hist.length === 1 ? 'the last video you watched' : `the last ${hist.length} videos you watched` })),
    el('div', { class: 'tp-row' }, hist.map(({ it, p }) => card(it, p))))
    : pool.length && !hist ? shelf(words.length || across ? '' : String(y), cap, pool)
    : el('p', { class: 'tp-note', text: words.length ? 'No list has that in its title.' : hist ? 'Nothing watched yet. Videos you watch are listed here.' : st.topic === 'fav' ? (st.unseen ? 'No favourites left to watch.' : 'No favourites yet. Tap the star on a list to keep it here.') : `No lists here for ${y}${st.unseen ? ' that you have not watched' : ''}.` }),
    el('div', { class: 'tp-foot' },
      el('span', { text: D.scanned_at ? `Last searched ${since(new Date(D.scanned_at * 1000).toISOString())}` : '' }),
      el('button', { class: 'btn ghost sm', type: 'button', 'data-edit': '1', text: 'Search for new lists', onclick: () => start({ scan: true }) }),
      D.removed?.length ? el('button', { class: 'btn ghost sm', type: 'button', 'data-edit': '1', text: `Removed videos (${D.removed.length})`, onclick: showRemoved }) : null));
}

/** The heading with the pages in it (it stays in view while you scroll), and the lists of this page. */
function shelf(k, cap, items) {
  const extra = D.extra_years.includes(Number(k));
  size = perPage();
  const pages = Math.ceil(items.length / size);
  st.page = Math.min(Math.max(1, st.page), pages);
  const from = (st.page - 1) * size;
  return el('section', {},
    el('div', { class: 'tp-top', id: 'tpTop', tabindex: '-1' }, el('h2', { text: cap }), el('span', { class: 'tp-count', text: `${items.length} list${items.length > 1 ? 's' : ''}` }), pages > 1 ? pager(pages) : null),
    el('div', { class: 'tp-row' }, items.slice(from, from + size).map((i) => card(i))),
    extra ? el('div', { class: 'tp-more', 'data-edit': '1' }, el('button', { type: 'button', class: 'btn ghost sm', text: `Remove ${k} from the years`, onclick: async () => { if (await change({ drop_year: Number(k) })) load(); } }))
      : k && !searched(Number(k)) ? el('div', { class: 'tp-more', 'data-edit': '1' }, el('button', { type: 'button', class: 'btn ghost sm', text: `Find more lists of ${k}`, onclick: () => start({ year: Number(k) }) })) : null);
}

/** Go to a page (1.62.5): only its lists are drawn, starting from the top of the shelf again. */
function goPage(n) {
  st.page = n;
  paint();
  page().scrollTop = 0;
  $('#tpTop')?.focus({ preventScroll: true });
}
/** Previous, 1 2 3 ... 13, "Next page 2"; on the last page the button says so. */
function pager(pages) {
  const p = st.page, near = innerWidth < 700 ? 1 : 2, nums = [];
  for (let n = 1; n <= pages; n++) if (n === 1 || n === pages || Math.abs(n - p) <= near || (p <= near + 2 && n <= 2 * near + 3) || (p >= pages - near - 1 && n >= pages - 2 * near - 2)) nums.push(n);
  const row = nums.flatMap((n, i) => {
    const gap = i ? n - nums[i - 1] : 1;                        // one page missing: show it rather than dots
    const b = (v) => el('button', { type: 'button', class: 'tp-num', 'aria-label': `Page ${v}`, 'aria-current': v === p ? 'page' : null, text: String(v), onclick: () => { if (v !== p) goPage(v); } });
    return gap === 2 ? [b(n - 1), b(n)] : gap > 2 ? [el('span', { class: 'tp-dots', 'aria-hidden': 'true', text: '…' }), b(n)] : [b(n)];
  });
  return el('nav', { class: 'tp-pager', 'aria-label': 'Pages' },
    el('button', { type: 'button', class: 'btn ghost sm tp-prev', disabled: p === 1, 'aria-label': 'Previous page', text: 'Previous', onclick: () => goPage(p - 1) }),
    el('div', { class: 'tp-nums' }, row),
    p < pages ? el('button', { type: 'button', class: 'btn sm tp-next', text: `Next page ${p + 1}`, onclick: () => goPage(p + 1) }) : el('span', { class: 'tp-last', text: 'Last page' }));
}

/** Add one video by its link; the helper works out its year (1.64.0). */
function askVideo() {
  const link = el('input', { type: 'text', inputmode: 'url', placeholder: 'https://www.youtube.com/watch?v=...', 'aria-label': 'YouTube link', autocomplete: 'off' });
  const go = el('button', { class: 'btn accent', type: 'submit', text: 'Add' }), msg = el('p', { class: 'tp-msg', role: 'status', 'aria-live': 'polite' });
  const form = el('form', { class: 'tp-find', novalidate: true }, link, go);
  const dlg = el('dialog', { class: 'sheet', 'aria-labelledby': 'tpAddT' },
    el('div', { class: 'sheet-head' }, el('h2', { id: 'tpAddT', text: 'Add a video' }), el('button', { class: 'close inline', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, sprite('close'))),
    el('div', { class: 'sheet-body' }, el('p', { style: 'margin:0', text: 'Paste a YouTube link, from any channel. The year is taken from the title, or from the date it was posted.' }), form, msg));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = link.value.trim();
    if (!text || go.disabled) { link.focus(); return; }
    msg.textContent = '';
    if (!(await deps.allowEdit())) return;
    go.disabled = true; go.textContent = 'Looking it up\u2026';
    try {
      const r = await api({ add: text });
      if (!r.id) throw new Error('The helper is an older version. Restart it, then try again.');
      await load(); dlg.close(); showAdded(r);
    } catch (err) { msg.textContent = err.message; go.disabled = false; go.textContent = 'Add'; link.focus(); }
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal(); link.focus();
}
/** Turn to the page with the new video on it. */
function showAdded(r) {
  const it = D.items.find((i) => idsOf(i).includes(r.id));
  if (!it) { toast('Added'); return; }
  const y = Math.min(it.year, D.years.find((n) => n <= new Date().getUTCFullYear()) || it.year);
  st.channel = ''; st.unseen = false; st.q = ''; $('#searchInput').value = '';
  st.topic = inTopic(it, 'all') ? 'all' : it.topics.includes('anticipated') ? 'anticipated' : 'monthly';
  const at = D.items.filter((i) => inTopic(i, st.topic) && inYear(i, y)).indexOf(it);
  st.year = y; st.page = Math.floor(Math.max(0, at) / perPage()) + 1;
  try { localStorage.setItem(YEAR, String(y)); } catch { /* storage blocked */ }
  paint();
  const c = page().querySelector(`[data-id="${it.id}"]`);
  c?.scrollIntoView({ block: 'center' }); c?.classList.add('fresh');
  toast(`${r.here ? 'Already on the Trophy Shelf, in' : 'Added to'} ${y}${r.here ? '' : it.year !== y ? ', under Most anticipated' : r.by === 'title' ? ', the year in its title' : r.by === 'date' ? ', when it was posted' : '. YouTube gave no date, so this year was used'}`, 5000);
}

/** Take videos off the Trophy Shelf (1.64.0). They stay off after a new search, until they are put back. */
async function remove(ids, what) {
  if (!(await change({ hide: ids }))) return false;
  await load();
  toast(`${what} removed`, 7000, { label: 'Undo', fn: async () => { if (await change({ unhide: ids })) { await load(); toast('Put back', 2000); } } });
  return true;
}
const whatIs = (it) => (it.parts ? `All ${it.parts.length} parts` : 'Video');
/** The list of removed videos, to put some or all back. */
function showRemoved() {
  const list = el('ul', { class: 'tp-gone' }), all = el('button', { class: 'btn ghost sm', type: 'button', text: 'Put all back' });
  const dlg = el('dialog', { class: 'sheet', 'aria-labelledby': 'tpGoneT' },
    el('div', { class: 'sheet-head' }, el('h2', { id: 'tpGoneT', text: 'Removed videos' }), el('button', { class: 'close inline', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, sprite('close'))),
    el('div', { class: 'sheet-body' }, el('p', { style: 'margin:0', text: 'These stay off the Trophy Shelf, also after a new search.' }), list, el('div', { class: 'btns' }, all)));
  const back = async (ids) => {
    if (!(await change({ unhide: ids }))) return;
    await load();
    if (D.removed?.length) draw(); else { dlg.close(); toast('Everything is back on the Trophy Shelf', 2500); }
  };
  const draw = () => fill(list, D.removed.map((v) => el('li', {}, thumb(v.id), el('span', {}, el('b', { text: v.title }), el('small', { text: v.channel })),
    el('button', { class: 'btn ghost sm', type: 'button', text: 'Put back', 'aria-label': `Put back: ${v.title}`, onclick: () => back([v.id]) }))));
  all.addEventListener('click', () => back(true));
  dlg.addEventListener('close', () => dlg.remove());
  draw(); document.body.append(dlg); dlg.showModal();
}

function star(it, cls = 'tp-star') {
  // works in view only too (1.64.4): a favourite is a bookmark, it changes nothing about the lists
  const b = el('button', { class: cls, type: 'button', 'aria-pressed': String(!!it.fav), 'aria-label': `${it.fav ? 'Remove from' : 'Add to'} favourites: ${it.title}`, title: it.fav ? 'A favourite' : 'Add to favourites' }, sprite('star'));
  b.addEventListener('click', async () => {
    const on = !it.fav;
    try { await api({ fav: idsOf(it), on }); } catch (e) { toast(e.message); return; }
    it.fav = on; paint();
    document.querySelectorAll('.tp-play .tp-act-star').forEach((n) => { n.setAttribute('aria-pressed', String(on)); });
    toast(on ? 'Added to favourites' : 'Removed from favourites', 2000);
  });
  return b;
}

/** How far an unfinished video was watched: a line along the bottom of its picture. */
const far = (p) => (p.pos && !p.seen && p.secs ? el('i', { class: 'tp-far', role: 'img', 'aria-label': `${Math.round(100 * p.pos / p.secs)}% watched` }, el('b', { style: `width:${Math.max(3, Math.min(100, 100 * p.pos / p.secs)).toFixed(1)}%` })) : null);
/** One tile: a list, or in History (h) one video of it that was watched. */
function card(it, h = null) {
  if (h) return el('article', { 'data-id': h.id, class: `tp-card${h.seen ? ' seen' : ''}` },
    el('button', { class: 'tp-open', type: 'button', 'aria-label': `Play ${h.title}`, onclick: (e) => play(it, e.currentTarget.closest('.tp-card'), h) },
      el('span', { class: 'tp-th' }, thumb(h.id), h.seen ? tick() : null, h.secs ? el('span', { class: 'tp-len', text: h.seen ? fmtLen(h.secs) : `${fmtLen(Math.max(1, h.secs - h.pos))} left` }) : null, far(h)),
      el('span', { class: 'tp-t', text: h.title }), el('span', { class: 'tp-c', text: `${it.channel} \u00b7 ${h.seen ? 'watched' : 'not finished,'} ${h.at > 1e9 ? since(new Date(h.at * 1000).toISOString()) : 'earlier'}` })), star(it),
    el('button', { class: 'tp-star tp-rm', type: 'button', 'data-edit': '1', title: 'Remove', 'aria-label': `Remove from the Trophy Shelf: ${h.title}`, onclick: () => remove([h.id], 'Video') }, sprite('close')));
  const secs = fmtLen(it.secs), np = it.parts?.length, seen = allSeen(it), n = seenN(it), pop = seen && popped.delete(it.id);
  return el('article', { 'data-id': it.id, class: `tp-card${np ? ' stack' : ''}${seen ? ' seen' : ''}` },
    el('button', { class: 'tp-open', type: 'button', 'aria-label': `Play ${it.title}`, onclick: (e) => play(it, e.currentTarget.closest('.tp-card')) },
      el('span', { class: 'tp-th' }, thumb(it.id), seen ? tick(pop) : isNew(it) ? el('span', { class: 'tp-new', text: 'New' }) : null, np ? el('span', { class: 'tp-parts', text: n && !seen ? `${n} of ${np} watched` : `${np} parts` }) : null, secs ? el('span', { class: 'tp-len', text: secs }) : null, np ? null : far(it)),
      el('span', { class: 'tp-t', text: it.title }), el('span', { class: 'tp-c', text: `${it.channel}${it.when ? ` · ${since(it.when)}` : ''}` })), star(it),
    el('button', { class: 'tp-star tp-rm', type: 'button', 'data-edit': '1', title: 'Remove', 'aria-label': `Remove from the Trophy Shelf: ${it.title}`, onclick: () => remove(idsOf(it), whatIs(it)) }, sprite('close')));
}

/** The player: the video, the parts of a series, favourite, remove. With Cinematic effects on it opens and closes like a
 *  game page (1.62.3): it flies out of the tapped tile, turns over and rattles, and is wiped away by a sweep of light. */
function play(it, src, first = null) {
  const dlg = el('dialog', { class: 'tp-play', 'aria-label': it.title });
  const frame = el('div', { class: 'tp-frame' }), yt = el('a', { class: 'btn ghost sm', target: '_blank', rel: 'noopener noreferrer', text: 'Open on YouTube' });
  const parts = el('ol', { class: 'tp-plist' }), flash = el('i', { class: 'card-flash', 'aria-hidden': 'true' });
  let landing = 0, closing = false, cur = null, ping = 0, started = false, sent = Date.now(), ending = 0;
  const seenBtn = el('button', { class: 'btn ghost sm', type: 'button', onclick: () => setSeen(cur, !cur.seen) });
  const paintSeen = () => {
    seenBtn.textContent = cur.seen ? 'Watched. Undo' : 'Mark as watched';
    for (const b of parts.querySelectorAll('button')) { const p = it.parts.find((x) => x.id === b.dataset.id); b.classList.toggle('seen', !!p.seen); }
  };
  const setSeen = (v, on) => {
    const was = v.seen;
    markSeen([v], on);
    if (on && !was && allSeen(it)) popped.add(it.id);
    paintSeen(); paint();
  };
  // YouTube's player tells the page around it how far it is, once it has been asked to (the "listening" message)
  const heard = (e) => {
    const f = frame.querySelector('iframe');
    if (!f || e.source !== f.contentWindow || e.origin !== PLAYER) return;
    clearInterval(ping);
    let i = null;
    try { i = JSON.parse(e.data)?.info; } catch { return; }
    if (!i || typeof i !== 'object') return;
    if (i.duration > 0) f.len = i.duration;
    if (i.currentTime > 0) f.at = i.currentTime;
    // the end of the video itself, not of an advert: the window closes, unless it is played again within a moment (1.66.1)
    if (i.playerState === 0 && f.len && !(cur.secs && Math.abs(f.len - cur.secs) > 10) && f.len - (f.at || 0) <= LEFT) { clearTimeout(ending); ending = setTimeout(close, 1500); }
    else if (i.playerState === 1 || i.playerState === 3) clearTimeout(ending);
    if (!f.done && !cur.seen && i.currentTime >= START && f.len && !(cur.secs && Math.abs(f.len - cur.secs) > 10) && f.len - i.currentTime > LEFT && Math.abs(i.currentTime - (f.kept || 0)) >= 5) {
      f.kept = i.currentTime; started = true;
      markPos(cur, i.currentTime);
      if (Date.now() - sent > 30000) { sent = Date.now(); pushProgress(); }
    }
    if (f.done || !f.len || (cur.secs && Math.abs(f.len - cur.secs) > 10)) return;       // another length: that is an advert
    if (i.playerState === 0 || (i.currentTime > 0 && f.len - i.currentTime <= LEFT)) {
      const again = cur.seen;                                  // watched before: it moves to the front of History, without a word
      f.done = true; setSeen(cur, true);
      if (!again) toast('Marked as watched', 2200);
    }
  };
  addEventListener('message', heard);
  const load = (v) => {
    clearTimeout(landing); clearTimeout(ending); clearInterval(ping);
    const f = el('iframe', { src: `${PLAYER}/embed/${v.id}?autoplay=1${!v.seen && v.pos ? `&start=${Math.max(0, v.pos - 3)}` : ''}&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`, title: v.title, referrerpolicy: 'strict-origin-when-cross-origin', allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true });
    frame.replaceChildren(f);
    ping = setInterval(() => f.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), PLAYER), 500);
  };
  const show = (v, wait = 0) => {
    if (started) pushProgress();                               // another part: the helper gets how far this one was
    cur = v;
    yt.href = `https://www.youtube.com/watch?v=${v.id}`;
    for (const b of parts.querySelectorAll('button')) b.setAttribute('aria-current', String(b.dataset.id === v.id));
    paintSeen();
    if (!wait) { load(v); return; }
    frame.replaceChildren(thumb(v.id));                        // the picture while the card is in the air, the video once it has landed
    landing = setTimeout(load, wait, v);
  };
  for (const p of it.parts || []) parts.append(el('li', {}, el('button', { type: 'button', dataset: { id: p.id }, onclick: () => show(p) }, tick(), el('span', { text: p.title }), el('i', { text: fmtLen(p.secs) }))));
  const close = () => {
    if (closing) return;
    closing = true;
    clearTimeout(landing); clearTimeout(ending); clearInterval(ping);
    if (!fxOn()) { dlg.close(); return; }
    frame.replaceChildren(thumb(cur.id));                      // stops the sound at once
    flip.getAnimations().forEach((a) => a.cancel());
    dlg.classList.add('vanishing');
    lightSweep(flip, { ms: VANISH_MS, host: dlg, dustHost: dlg });
    sfx('close');
    setTimeout(() => {
      const dust = dlg.querySelector('.sweep-dust');           // the last of the dust settles over the page
      if (dust) document.body.append(dust);
      if (dlg.open) dlg.close();
    }, VANISH_MS);
  };
  const card = el('div', { class: `tp-pcard${it.parts ? ' has-parts' : ''}` },
    el('div', { class: 'tp-phead' }, el('div', {}, el('h3', { text: it.title }), el('p', { text: `${it.channel}${it.when ? ` · ${since(it.when)}` : ''}` })), el('button', { class: 'icon', type: 'button', 'aria-label': 'Close the video', onclick: close }, sprite('close'))),
    el('div', { class: 'tp-pbody' }, frame, it.parts ? parts : null),
    el('div', { class: 'tp-acts' }, star(it, 'tp-star tp-act-star'), seenBtn, yt,
      it.parts ? el('button', { class: 'btn ghost sm', type: 'button', 'data-edit': '1', text: 'Remove this part', onclick: async () => { if (await remove([cur.id], 'Part')) close(); } }) : null,
      el('button', { class: 'btn ghost sm', type: 'button', 'data-edit': '1', text: it.parts ? `Remove all ${it.parts.length} parts` : 'Remove', onclick: async () => { if (await remove(idsOf(it), whatIs(it))) close(); } })));
  const flip = el('div', { class: 'card-flip tp-flip' }, el('div', { class: 'card-back', 'aria-hidden': 'true' }, el('i', { class: 'cb-title', text: it.title }), el('b', { class: 'cb-bar' })), card, flash);
  dlg.append(flip);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('close', () => { clearTimeout(landing); clearTimeout(ending); clearInterval(ping); removeEventListener('message', heard); unsweep(flip); dlg.remove(); if (started) { pushProgress(); paint(); } });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  unsweep(null, true);                                         // dust still falling from the last one
  dlg.showModal();
  const moved = flipOpen(flip, flash, src);
  sfx(moved ? 'open' : 'tick');
  show(first || it.parts?.[0] || it, moved ? FLIP_MS + 100 : 0);
}
