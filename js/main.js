import { $, $$, el, fill, norm, clamp, debounce, toast, ago, playersText, playersNum, playersNoun, fmtRange, fmtBytes, fmtDate, fmtDateTime, cmpVer, checkCompat, todayISO, fxOn, setFx, REDUCED, WEIGHT_BANDS } from './util.js';
import { soundOn, setSound, sfx } from './sfx.js';
import { confetti } from './fx.js';
import { APP_VERSION, APP_BUILD_DATE, SCHEMA_VERSION } from './version.js';
import * as store from './store.js';
import * as status from './status.js';
import * as images from './images.js';
import * as media from './media.js';
import * as io from './io.js';
import { Coverflow } from './coverflow.js';
import * as detail from './detail.js';
import { Wall } from './wall.js';
import { Spines, die } from './spines.js';
import { openAppExport } from './appexport.js';
import { openReset, JUST_RESET } from './reset.js';
import * as library from './library.js';
import { openBggCollection, readCollectionFile } from './bggcoll.js';
import { renderHowTo } from './howto.js';
import { openSendToClient, getFromServer, onServer } from './handoff.js';
import * as sync from './sync.js';
import * as fullscreen from './fullscreen.js';
import * as autoplay from './autoplay.js';
import { askCullReason } from './cullreasons.js';
import { askRating, miniStars, RATING_WORDS } from './ratings.js';
import { icon, fact } from './icons.js';
import { initQuick } from './quick.js';
import { isSimple, setMode, onMode } from './mode.js';
import { stamp } from './stamp.js';
import { renderStats } from './stats.js';
import { initPeek } from './peek.js';
import { playPick, stopPick, when } from './pickstage.js';
import { renderChannels } from './channels.js';
import * as editlock from './editlock.js';
import * as tops from './toplists.js';

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------
const UI_KEY = 'shelf.ui.v1';
const ui = (() => { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch { return {}; } })();
const saveUi = () => { try { localStorage.setItem(UI_KEY, JSON.stringify({ tab: S.tab, sort: S.sort, chips: [...S.chips], last: S.lastId, view: S.view })); } catch { /* ignore */ } };

/** The More filters / Tonight bar choices, all off. `copy` (1.59.1): genuine, bootleg, pnp, or 'notgenuine' for either of the last two. */
const ADV0 = { players: '', minutes: '', band: '', rating: '', type: '', mechanism: '', franchise: '', copy: '' };

const S = {
  header: null, games: [], byId: new Map(), channels: [],
  view: ['wall', 'spines'].includes(ui.view) ? ui.view : 'carousel', sel: new Set(), wallOpen: -1,
  tab: ui.tab || 'owned', sort: ui.sort || 'az', chips: new Set(ui.chips || []),
  adv: { ...ADV0 },
  q: '', lastId: ui.last || null, shuffleSeed: Math.random(),
  list: [], dirty: false, packFailed: false, importing: false, lastPick: null,
};

const CHIPS = [
  { id: 'solo', label: 'Playable solo', icon: 'solo', fn: (g) => g.solo === true },
  { id: 'coop', label: 'Co-op', icon: 'coop', fn: (g) => g.mechanisms.includes('Cooperative Game') },
  { id: 'cull', label: 'Cull list', icon: 'cull', fn: (g) => onCullList(g) },
];
for (const id of [...S.chips]) if (!CHIPS.some((c) => c.id === id)) S.chips.delete(id);      // chips that moved into the Tonight bar
const BANDS = WEIGHT_BANDS;
/** On the cull list: a game you own that you have marked Cull. Those stay off the shelf until the Cull list chip is on. */
const onCullList = (g) => status.statusOf(g.id) === 'owned' && status.isCull(g.id);
const SORTS = [['az', 'Name, A to Z'], ['za', 'Name, Z to A'], ['unplayed', 'Longest unplayed first'], ['year_desc', 'Release year, newest first'], ['year_asc', 'Release year, oldest first'], ['rating_desc', 'Highest rated first'], ['weight_asc', 'Lightest first'], ['weight_desc', 'Heaviest first'], ['time_asc', 'Shortest first'], ['time_desc', 'Longest first'], ['shuffle', 'Shuffled']];
const SORT_SHORT = { az: 'A to Z', za: 'Z to A', unplayed: 'Unplayed', year_desc: 'Newest', year_asc: 'Oldest', rating_desc: 'Top rated', weight_asc: 'Lightest', weight_desc: 'Heaviest', time_asc: 'Shortest', time_desc: 'Longest', shuffle: 'Shuffled' };

const sortTitle = (g) => norm(g.title).replace(/^(the|a|an) /, '');
function seeded(id, seed) { let h = 2166136261 ^ Math.floor(seed * 1e9); for (const c of id) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
const SORT_FN = {
  az: (a, b) => sortTitle(a).localeCompare(sortTitle(b), undefined, { numeric: true }),
  za: (a, b) => sortTitle(b).localeCompare(sortTitle(a), undefined, { numeric: true }),
  unplayed: (a, b) => (status.lastPlayed(a.id) || '0000').localeCompare(status.lastPlayed(b.id) || '0000') || SORT_FN.az(a, b),      // never played first
  year_desc: (a, b) => (b.year || 0) - (a.year || 0) || SORT_FN.az(a, b),                   // games with no year go last
  year_asc: (a, b) => (a.year || 9999) - (b.year || 9999) || SORT_FN.az(a, b),
  rating_desc: (a, b) => status.ratingOf(b.id) - status.ratingOf(a.id) || SORT_FN.az(a, b),      // games you have not rated come last
  weight_asc: (a, b) => a.weight - b.weight || SORT_FN.az(a, b),
  weight_desc: (a, b) => b.weight - a.weight || SORT_FN.az(a, b),
  time_asc: (a, b) => a.minutes[1] - b.minutes[1] || SORT_FN.az(a, b),
  time_desc: (a, b) => b.minutes[1] - a.minutes[1] || SORT_FN.az(a, b),
  shuffle: (a, b) => seeded(a.id, S.shuffleSeed) - seeded(b.id, S.shuffleSeed),
};

// ---------------------------------------------------------------------------
// wish games that are not in the data yet: placeholders with generated box art
// ---------------------------------------------------------------------------
function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
const xml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function wishArt(title, label = 'On the wish list') {
  let h = 2166136261;
  for (const c of title) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  const hue = (h >>> 0) % 360;
  const c1 = hslHex(hue, 58, 46), c2 = hslHex((hue + 48) % 360, 52, 24);
  const lines = [];
  for (const w of title.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + ' ' + w).length <= 13) lines[lines.length - 1] = last + ' ' + w; else lines.push(w);
  }
  const shown = lines.slice(0, 5);
  if (lines.length > 5) shown[4] += '…';
  const size = shown.length > 3 ? 54 : 68, lh = size * 1.12;
  const y0 = 300 - ((shown.length - 1) * lh) / 2 + size * 0.34;
  const text = shown.map((l, i) => `<text x="300" y="${(y0 + i * lh).toFixed(0)}" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="${size}" fill="#fff8ec">${xml(l)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="600" height="600" fill="url(#g)"/><rect x="34" y="34" width="532" height="532" fill="none" stroke="#fff8ec" stroke-opacity=".55" stroke-width="4" stroke-dasharray="14 10"/>${text}<text x="300" y="548" text-anchor="middle" font-family="Arial,sans-serif" font-size="26" fill="#fff8ec" fill-opacity=".75">${xml(label)}</text></svg>`;
  return { url: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, c1, c2 };
}
function wishGame(id, rec) {
  const art = wishArt(rec.title, rec.status === 'wish' ? 'On the wish list' : '');
  const i = rec.info || null;          // details fetched by the lookup, if the game was added by name
  return {
    id, title: rec.title, bgg: rec.bgg || null, wishOnly: true, info: i, hasInfo: !!i, year: Number(i?.year) || null,
    desc: i?.short || (i?.desc ? i.desc.slice(0, 220) : 'Not in the game data yet. The full profile arrives the next time the game data is rebuilt.'),
    players: i?.players || [0, 0], minutes: i?.minutes || [0, 0], weight: i?.weight || 0,
    types: i?.types || [], mechanisms: i?.mechanisms || [], solo: Number(i?.players?.[0]) === 1 || null, franchise: null,   // 1.57.3: BGG says 1 player = playable solo
    aspect: 1, c1: art.c1, c2: art.c2, ph: art.url, coverUrl: art.url, hasGallery: false,
  };
}
let wishSig = '';
/** Rebuild the game list when wish placeholders were added, edited or removed. Returns true if it changed. */
function syncWishGames() {
  const rows = status.placeholders();
  const gone = S.base.filter((g) => status.isDeleted(g.id)).map((g) => g.id);    // deleted games from the game data (1.49.4)
  const sig = gone.join(',') + '\n' + rows.map(([id, r]) => `${id}|${r.status === 'wish' ? 'w' : ''}|${r.title}|${r.bgg || ''}|${r.info ? JSON.stringify(r.info).length : 0}`).join('\n');
  if (sig === wishSig) return false;
  wishSig = sig;
  const out = new Set(gone);
  S.games = [...S.base.filter((g) => !out.has(g.id)), ...rows.map(([id, r]) => wishGame(id, r))];
  S.byId = new Map(S.games.map((g) => [g.id, g]));
  return true;
}

/** Playable solo: your own say on a game (status.setSolo, 1.57.4) wins over BGG / the game data. Returns true if any changed. */
function applySolo() {
  let changed = false;
  for (const g of S.games) {
    if (!('soloAuto' in g)) g.soloAuto = g.solo;
    const own = status.soloOf(g.id);
    const v = own === undefined ? g.soloAuto : own;
    if (g.solo !== v) { g.solo = v; changed = true; }
  }
  return changed;
}

function matches(g) {
  const st = status.statusOf(g.id);
  if (S.tab !== 'all' && st !== S.tab) return false;
  if (S.q && !norm(g.title).includes(S.q)) return false;
  if (g.wishOnly && !g.hasInfo && (S.chips.size || Object.values(S.adv).some(Boolean))) return false;   // no details to filter on
  if (S.tab !== 'all' && !S.chips.has('cull') && onCullList(g)) return false;           // culled games are hidden on the shelf unless you ask for the Cull list; the All tab shows everything
  for (const id of S.chips) { const c = CHIPS.find((x) => x.id === id); if (c && !c.fn(g)) return false; }
  const a = S.adv;
  if (a.players && !(g.players[0] <= +a.players && g.players[1] >= +a.players)) return false;
  if (a.minutes && g.minutes[1] > +a.minutes) return false;
  if (a.band) { const [lo, hi] = BANDS[a.band]; if (g.weight < lo || g.weight >= hi) return false; }
  if (a.rating) {                                                  // your own stars: "4" means 4 or more, "none" means not rated yet
    const r = status.ratingOf(g.id);
    if (a.rating === 'none' ? r > 0 : r < +a.rating) return false;
  }
  if (a.type && !g.types.includes(a.type)) return false;
  if (a.mechanism && !g.mechanisms.includes(a.mechanism)) return false;
  if (a.franchise && g.franchise !== a.franchise) return false;
  if (a.copy) { const c = status.copyOf(g.id); if (a.copy === 'notgenuine' ? c === 'genuine' : c !== a.copy) return false; }
  return true;
}
const advCount = () => ['type', 'mechanism', 'franchise', 'copy'].filter((k) => S.adv[k]).length;   // players, time and weight show on the Tonight bar      // the sort order has its own button now
const byName = () => S.sort === 'az' || S.sort === 'za';

// ---------------------------------------------------------------------------
// carousel wiring
// ---------------------------------------------------------------------------
let cf;
let glowFlip = false;

function setGlow(g) {
  const own = g ? media.coverRec(g.id) : null;       // a cover you chose brings its own colours
  const c1 = own?.c1 || g?.c1 || '#e9b44c';
  const c2 = own?.c2 || g?.c2 || '#7b6cf0';
  document.documentElement.style.setProperty('--glow1', c1);
  document.documentElement.style.setProperty('--glow2', c2);
  const next = $(glowFlip ? '#glowA' : '#glowB');
  const prev = $(glowFlip ? '#glowB' : '#glowA');
  glowFlip = !glowFlip;
  next.style.background = `radial-gradient(78% 62% at 50% 36%, ${c1}58 0%, transparent 72%), radial-gradient(60% 55% at 8% 96%, ${c2}44 0%, transparent 70%), radial-gradient(55% 50% at 96% 90%, ${c1}30 0%, transparent 70%)`;
  next.classList.add('on');
  prev.classList.remove('on');
}

const gaugeEl = (w) => detail.gauge(w);
/** "Your rating" as five small stars in an info line, or nothing for a game you have not rated. */
function ratingTag(g) {
  const n = status.ratingOf(g.id);
  if (!n || status.statusOf(g.id) === 'wish') return null;
  return fact('', '', { cls: 'rating', tip: `Your rating: ${n} of 5, ${RATING_WORDS[n].toLowerCase()}`, extra: miniStars(n), lab: RATING_WORDS[n] });
}
function updateInfo(g) {
  const t = $('#gTitle'), m = $('#gMeta'), b = $('#gBlurb');
  if (!g) { t.textContent = ''; m.replaceChildren(); b.textContent = ''; return; }
  t.textContent = g.title;
  const rec = status.get(g.id);
  const st = status.statusOf(g.id);
  const stTag = st !== 'owned' ? fact(st, `${status.STATUS_LABEL[st]}${rec?.date ? ' ' + fmtDate(rec.date) : ''}`, { cls: 'status', tip: 'Status' }) : null;
  const cullTag = st === 'owned' && rec?.cull ? fact('cull', '', { cls: 'status cull', tip: rec.cull_reason ? `On your cull list: ${rec.cull_reason}` : 'On your cull list', lab: status.lastPlayed(g.id) ? `Cull candidate, last played ${ago(status.lastPlayed(g.id))}` : 'Cull candidate, never played' }) : null;
  // a game added by name may have no players, time or weight yet
  const parts = [
    g.year ? fact('calendar', String(g.year), { cls: 'year', tip: 'Published' }) : null,
    g.players[1] > 0 ? fact('players', playersNum(g.players), { lab: playersNoun(g.players), tip: 'Players' }) : null,
    g.minutes[1] > 0 ? fact('clock', `${fmtRange(g.minutes[0], g.minutes[1])} min`, { tip: 'Play time' }) : null,
    g.weight > 0 ? fact('', '', { tip: `Weight: ${detail.weightWord(g.weight)}`, extra: gaugeEl(g.weight), lab: detail.weightWord(g.weight) }) : null,
    status.playsOf(g.id) ? fact('played', String(status.playsOf(g.id)), { lab: status.playsOf(g.id) > 1 ? ' plays' : ' play', tip: `Last played ${ago(status.lastPlayed(g.id))}` }) : null,
  ].filter(Boolean);
  fill(m, parts.length ? parts : el('span', { class: 'm', text: 'No details yet' }),
    g.solo ? fact('solo', '', { cls: 'solo', tip: 'Playable solo', lab: 'Playable solo' }) : null, ratingTag(g), stTag, cullTag);
  b.textContent = rec?.note && st === 'wish' ? rec.note : g.desc;
}

let pendingFocus = -1;
function onFocusChange(i) {
  pendingFocus = i;
  requestAnimationFrame(() => {
    if (pendingFocus < 0) return;
    const g = S.list[pendingFocus];
    pendingFocus = -1;
    updateInfo(g);
    if (g) { glowSoon(g); S.lastId = g.id; saveUiSoon(); document.title = `${g.title} · Hidden Shelf`; }
    updateScrubThumb();
  });
}
const saveUiSoon = debounce(saveUi, 400);
// during a quick flick the backdrop only re-colours once the cards slow down (big gradients are the costly repaint)
let glowTimer = 0, glowFirst = true;
function glowSoon(g) {
  clearTimeout(glowTimer);
  if (glowFirst) { glowFirst = false; setGlow(g); return; }
  glowTimer = setTimeout(() => setGlow(g), 130);
}

// ---------------------------------------------------------------------------
// scrubber
// ---------------------------------------------------------------------------
const track = $('#track'), thumb = $('#thumb');
function renderScrub() {
  const n = S.list.length;
  $('#posTotal').textContent = n;
  $('#ticks').style.background = n > 1 && n < 260 ? `repeating-linear-gradient(90deg, rgba(243,239,231,.55) 0 1px, transparent 1px calc(100% / ${n}))` : '';
  const letters = $('#letters');
  letters.replaceChildren();
  if (byName() && n > 1) {
    const seen = new Set();
    const firsts = [];
    S.list.forEach((g, i) => {
      const ch = sortTitle(g)[0]?.toUpperCase() || '#';
      const L = /[A-Z]/.test(ch) ? ch : '#';
      if (!seen.has(L)) { seen.add(L); firsts.push([L, i]); }
    });
    const width = track.clientWidth || 600;
    let lastX = -99;
    for (const [L, i] of firsts) {            // drop letters that would sit on top of each other
      const x = ((i + 0.5) / n) * width;
      if (x - lastX < 17) continue;
      lastX = x;
      letters.append(el('span', { style: `left:${(x / width) * 100}%`, text: L }));
    }
  }
  track.setAttribute('aria-valuemin', 1); track.setAttribute('aria-valuemax', n);
  updateScrubThumb();
}
function updateScrubThumb() {
  const n = S.list.length;
  const i = cf ? cf.index : 0;
  thumb.style.left = n ? `${((i + 0.5) / n) * 100}%` : '0';
  thumb.style.visibility = n ? 'visible' : 'hidden';
  $('#posNow').textContent = n ? i + 1 : 0;
  track.setAttribute('aria-valuenow', n ? i + 1 : 0);
}
function scrubTo(e, fast) {
  const r = track.getBoundingClientRect();
  const n = S.list.length;
  if (!n) return;
  const i = clamp(Math.floor(((e.clientX - r.left) / r.width) * n), 0, n - 1);
  cf.goTo(i, { jump: fast && Math.abs(i - cf.index) > 10 });
}
let scrubbing = false;
track.addEventListener('pointerdown', (e) => { scrubbing = true; track.setPointerCapture(e.pointerId); scrubTo(e, true); });
track.addEventListener('pointermove', (e) => { if (scrubbing) scrubTo(e, true); });
track.addEventListener('pointerup', () => { scrubbing = false; });
track.addEventListener('pointercancel', () => { scrubbing = false; });
track.addEventListener('keydown', (e) => {
  const k = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[e.key];
  if (e.key === 'Enter') { e.preventDefault(); openCurrent(); } else if (k) { e.preventDefault(); Math.abs(k) === 1 ? cf.stepWrap(k) : cf.step(k); } else if (e.key === 'Home') { e.preventDefault(); cf.goTo(0); } else if (e.key === 'End') { e.preventDefault(); cf.goTo(S.list.length - 1); }
});

// ---------------------------------------------------------------------------
// filtering, tabs, chips
// ---------------------------------------------------------------------------
function applyFilter(keepId) {
  // on the wall, "where you are" is wherever you have scrolled to, not the carousel's game
  const prevIdx = keepId === undefined ? viewIndex() : (cf ? cf.index : 0);
  const keep = keepId === undefined ? S.list[prevIdx]?.id : keepId;
  S.list = S.games.filter(matches).sort(SORT_FN[S.sort]);
  paintAuto();                                                 // the auto-rotate toggle hides with fewer than two games
  let idx = keep ? S.list.findIndex((g) => g.id === keep) : -1;
  if (idx < 0) idx = keepId === null ? 0 : clamp(prevIdx, 0, Math.max(0, S.list.length - 1));
  S.dirty = false;
  const ym = S.sort.startsWith('year') ? '1' : '';           // the release year is drawn on the covers while sorted by year
  $('#stage').dataset.yearmode = ym; $('#wall').dataset.yearmode = ym;
  cf.setCount(S.list.length, idx);
  const here = new Set(S.list.map((g) => g.id));
  for (const id of [...S.sel]) if (!here.has(id)) S.sel.delete(id);      // a selection only holds games that are shown
  if (S.view === 'wall') wall.setCount(S.list.length, S.list.length ? idx : null);
  if (S.view === 'spines') spines.setCount(S.list.length, S.list.length ? idx : null);
  $('#spines').dataset.yearmode = ym;
  syncSelection();
  renderScrub();
  renderTabs();
  renderChips();
  renderHiddenNote();
  const empty = S.list.length === 0;
  $('#empty').hidden = !empty;
  if (empty) {
    const filtering = S.q || S.chips.size || Object.values(S.adv).some(Boolean);
    $('#emptyTitle').textContent = filtering ? 'No games match' : S.tab === 'owned' ? 'Your shelf is empty' : S.tab === 'wish' ? 'No wish games yet' : 'Nothing here yet';
    $('#emptyText').textContent = filtering ? 'Try removing a filter or searching for something else.'
      : S.tab === 'owned' ? 'Switch to another tab to see games that have left the shelf.'
        : S.tab === 'wish' ? (isSimple() ? 'Games you mark as Wish will appear here. Tap the lock at the top to allow editing.' : lookupOn ? 'Add a game you want with the button above, or mark any game as Wish on its page.' : 'Mark any game as Wish on its page and it will appear here.')
          : `Games you mark as ${S.tab === 'sold' ? 'sold' : 'given away'} will appear here.`;
    $('#emptyReset').hidden = !filtering;
    $('#wallEmptyTitle').textContent = $('#emptyTitle').textContent;
    $('#wallEmptyText').textContent = $('#emptyText').textContent;
    $('#wallEmptyReset').hidden = !filtering;
    $('#spineEmptyTitle').textContent = $('#emptyTitle').textContent;
    $('#spineEmptyText').textContent = $('#emptyText').textContent;
    $('#spineEmptyReset').hidden = !filtering;
    updateInfo(null);
    document.title = 'Hidden Shelf';
  }
  $('#stage').setAttribute('aria-hidden', String(empty));
  $('#wallEmpty').hidden = !empty;
  $('#spineEmpty').hidden = !empty;
  const nothing = S.games.length === 0;                       // not even a game on any list: a reset shelf, waiting for a backup
  $('#welcome').hidden = !nothing;
  if (nothing) { $('#empty').hidden = true; $('#wallEmpty').hidden = true; $('#spineEmpty').hidden = true; }
  saveUi();
}

// ---------------------------------------------------------------------------
// wall of games: view switch, selection and bulk actions
// ---------------------------------------------------------------------------
let wall, spines;
const letterFirsts = () => {
  if (!byName()) return [];
  const seen = new Set(), out = [];
  S.list.forEach((g, i) => {
    const ch = sortTitle(g)[0]?.toUpperCase() || '#';
    const L = /[A-Z]/.test(ch) ? ch : '#';
    if (!seen.has(L)) { seen.add(L); out.push([L, i]); }
  });
  return out;
};
const tileMeta = (g) => {                 // players and time as short values; the year has its own line on the tile
  const p = g.players[1] > 0 ? playersNum(g.players) : '';
  const t = g.minutes[1] > 0 ? `${fmtRange(g.minutes[0], g.minutes[1])}′` : '';
  return { p, t, none: p || t ? '' : (status.statusOf(g.id) === 'wish' ? 'Wish list' : 'No details yet') };
};

/** Where you are, as an index into the list, in whichever view is showing. */
function viewIndex() {
  if (S.view === 'wall' && wall) return wall.centerIndex();
  if (S.view === 'spines' && spines) return spines.centerIndex();
  return cf ? cf.index : 0;
}
function paintView() {
  $('#app').dataset.view = S.view;
  $('#wall').hidden = S.view !== 'wall';
  $('#spines').hidden = S.view !== 'spines';
  const cup = tops.isOpen();                      // the Trophy Shelf lies over the view, which waits underneath (1.63.0)
  for (const b of $$('#viewSeg [data-view]')) b.setAttribute('aria-pressed', String(!cup && b.dataset.view === S.view));
  for (const b of $$('.cupbtn')) b.setAttribute('aria-pressed', String(cup));
  const next = VIEWS[(VIEWS.indexOf(S.view) + 1) % VIEWS.length];
  const nm = VIEW_NAME[next];
  const b = $('#viewBtn');
  b.setAttribute('aria-label', `Show the ${nm.toLowerCase()}`); b.setAttribute('data-tip', nm);
  $('#viewUse').setAttribute('href', `#i-view_${next === 'carousel' ? 'flow' : next}`);
}
const VIEWS = ['carousel', 'wall', 'spines'];
const VIEW_NAME = { carousel: 'Carousel', wall: 'Wall of games', spines: 'Spine shelf' };

function setView(v) {
  tops.closeTops();
  if (v === S.view) return;
  const at = viewIndex();                       // read where you are while the old view is still showing
  const from = S.view;
  S.view = v;
  paintView();
  const n = S.list.length;
  if (v === 'wall') {
    if (n) cf.goTo(clamp(at, 0, n - 1), { jump: true });
    wall.setCount(n, n ? cf.index : null);
    syncSelection();
  } else if (v === 'spines') {
    if (n) cf.goTo(clamp(at, 0, n - 1), { jump: true });
    spines.setCount(n, n ? cf.index : null);
  } else {
    cf.measure();
    if (n) cf.goTo(from === 'wall' && S.sel.size && S.list.some((g) => S.sel.has(g.id)) ? S.list.findIndex((g) => S.sel.has(g.id)) : at, { jump: true });
  }
  saveUi();
}

function syncSelection() {
  if (!wall) return;
  wall.selecting = S.sel.size > 0;
  $('#wall').dataset.selecting = S.sel.size ? '1' : '';
  wall.refresh();
  renderBulk();
}
function toggleSel(i) {
  const g = S.list[i];
  if (!g || isSimple()) return;                     // ticking games only leads to changes, so view only has no selection
  S.sel.has(g.id) ? S.sel.delete(g.id) : S.sel.add(g.id);
  syncSelection();
}

async function bulk(label, fn) {
  const ids = [...S.sel];
  if (!ids.length) return;
  const snap = status.snapshot(ids);
  await fn(ids);
  S.sel.clear();
  syncSelection();
  toast(`${label}: ${ids.length} game${ids.length > 1 ? 's' : ''}`, 7000, { label: 'Undo', fn: () => status.restore(snap) });
}

/** Opens the "Top Shelf export" window. Ticked games on the wall are put in the list first. */
function exportForApp() {
  openAppExport({
    games: S.games.filter((g) => !g.wishOnly || media.coverRec(g.id)),      // a wish placeholder only has drawn art, unless you gave it a cover
    initial: S.list.filter((g) => S.sel.has(g.id)).map((g) => g.id),
    cover: (g) => images.getUrl('cover', g),
    statusOf: (id) => status.statusOf(id),
    labels: status.STATUS_LABEL,
  });
}

/** Fills the hover card on a wall tile. Solo options come from the full game record, loaded the first time. */
async function peekBuild(g, card) {
  const st = status.statusOf(g.id), rec = status.get(g.id);
  const n = status.playsOf(g.id);
  fill(card,
    el('b', { class: 'pk-title', text: g.title }),
    el('div', { class: 'pk-facts' },
      g.year ? fact('calendar', String(g.year), { tip: 'Published' }) : null,
      g.players[1] > 0 ? fact('players', playersNum(g.players), { lab: playersNoun(g.players), tip: 'Players' }) : null,
      g.minutes[1] > 0 ? fact('clock', `${fmtRange(g.minutes[0], g.minutes[1])} min`, { tip: 'Play time' }) : null,
      g.weight > 0 ? fact('', '', { tip: 'Weight', extra: gaugeEl(g.weight), lab: detail.weightWord(g.weight) }) : null),
    ratingTag(g) ? el('div', { class: 'pk-facts' }, ratingTag(g)) : null,
    st !== 'owned' ? el('div', { class: 'pk-facts' }, fact(st, `${status.STATUS_LABEL[st]}${rec?.date ? ' ' + fmtDate(rec.date) : ''}`, { cls: 'status' })) : null,
    rec?.cull ? el('div', { class: 'pk-facts' }, fact('cull', '', { cls: 'status cull', lab: rec.cull_reason ? `Cull: ${rec.cull_reason}` : 'On your cull list' })) : null,
    n ? el('div', { class: 'pk-facts' }, fact('played', `${n}`, { lab: n > 1 ? ' plays' : ' play', tip: 'Plays' }), el('span', { class: 'pk-sub', text: `last ${ago(status.lastPlayed(g.id))}` })) : null,
    rec?.note ? el('p', { class: 'pk-note', text: rec.note }) : null);
  if (g.wishOnly) return;
  try {
    const { byId } = await detail.loadCollection();
    const modes = byId.get(g.id)?.solo?.modes || [];
    if (modes.length && card.isConnected) card.append(el('div', { class: 'pk-facts' }, fact('solo', '', { lab: `Solo: ${modes.slice(0, 2).map((m) => m.name).join(', ')}${modes.length > 2 ? ` and ${modes.length - 2} more` : ''}` })));
  } catch { /* the peek works without it */ }
}

/** The element a status stamp lands on: the game's cover on its page, its tile on the wall, or its box on the shelf. */
function stampAnchor(g) {
  if (detail.isOpen()) return $('#dCover');
  const i = S.list.indexOf(g);
  return S.view === 'wall' ? wall.els.get(i)?.querySelector('.art') : cf.els.get(i);
}

/** The ring of quick actions for one game (press and hold, or right-click). */
function quickActions(g) {
  const cur = status.statusOf(g.id);
  const setTo = (st) => async () => {
    const snap = status.snapshot([g.id]);
    await status.setMany([g.id], st, { date: todayISO() });
    stamp(st === 'owned' && cur === 'wish' ? 'got' : st, stampAnchor(g));
    if (st === 'owned' && cur === 'wish') { const at = stampAnchor(g); if (at) confetti(at); sfx('fanfare'); }
    toast(`${status.STATUS_LABEL[st]}: ${g.title}`, 7000, { label: 'Undo', fn: () => status.restore(snap) });
  };
  const acts = [{ id: 'open', label: 'Open', icon: 'open', run: () => openFromWall(S.list.indexOf(g), null) }];
  for (const st of status.STATUSES) if (st !== cur) acts.push({ id: st, label: st === 'wish' ? 'Wish' : status.STATUS_LABEL[st], icon: st, run: setTo(st) });
  if (cur !== 'wish') {
    const now = status.ratingOf(g.id);
    acts.push({ id: 'rate', label: now ? `Rated ${now}, change` : 'Rate', icon: 'star', on: !!now, run: async () => {
      const n = await askRating(g.title, now);
      if (n === null) return;
      const snap = status.snapshot([g.id]);
      await status.setRating(g.id, n);
      toast(n ? `${g.title}: ${n} of 5 stars` : `Rating cleared: ${g.title}`, 6000, { label: 'Undo', fn: () => status.restore(snap) });
    } });
  }
  if (cur === 'owned') {
    acts.push({ id: 'played', label: 'Played it', icon: 'played', run: async () => {
      const undo = await status.logPlay(g.id);
      stamp('played', stampAnchor(g));
      toast(`Play logged: ${g.title}`, 6000, { label: 'Undo', fn: undo });
    } });
    const on = status.isCull(g.id);
    acts.push({ id: 'cull', label: on ? 'Take off cull list' : 'Cull', icon: 'cull', on, run: async () => { const reason = on ? undefined : await askCullReason(g.title); if (reason === null) return; const snap = status.snapshot([g.id]); await status.setCull(g.id, !on, reason); stamp(on ? 'keep' : 'cull', stampAnchor(g)); toast(on ? 'Taken off your cull list' : 'On your cull list now. Tap Cull list to see it.', 7000, { label: 'Undo', fn: () => status.restore(snap) }); } });
  }
  return acts;
}

function renderBulk() {
  const host = $('#bulk');
  host.hidden = S.sel.size === 0;
  if (host.hidden) { host.replaceChildren(); return; }
  const b = (text, fn, cls = '') => el('button', { type: 'button', class: cls, text, onclick: fn });
  host.replaceChildren(
    el('span', { class: 'count-sel', text: `${S.sel.size} selected` }),
    b('Cull', async () => { const n = S.sel.size; const reason = await askCullReason(`${n} game${n > 1 ? 's' : ''}`); if (reason !== null) bulk('Marked to cull', (ids) => status.setCullMany(ids, true, reason)); }, 'cull'),
    b('Keep (clear cull)', () => bulk('Taken off the cull list', (ids) => status.setCullMany(ids, false))),
    b('Sold', () => bulk('Marked as sold', (ids) => status.setMany(ids, 'sold', { date: todayISO() }))),
    b('Given away', () => bulk('Marked as given away', (ids) => status.setMany(ids, 'given_away', { date: todayISO() }))),
    b('Wish', () => bulk('Added to wish list', (ids) => status.setMany(ids, 'wish'))),
    b('Owned', () => bulk('Marked as owned', (ids) => status.setMany(ids, 'owned'))),
    b('Top Shelf export…', () => exportForApp(), 'quiet'),
    b('Select all shown', () => { S.list.forEach((g) => S.sel.add(g.id)); syncSelection(); }, 'quiet'),
    b('Clear', () => { S.sel.clear(); syncSelection(); }, 'quiet'));
}

/** "3 on the cull list are hidden": a reminder under the shelf, and one tap to show them. */
function renderHiddenNote() {
  const note = $('#hiddenNote');
  const n = S.chips.has('cull') || S.tab !== 'owned' ? 0 : S.games.filter(onCullList).length;
  note.hidden = !n;
  if (n) note.textContent = `${n} game${n > 1 ? 's' : ''} on your cull list ${n > 1 ? 'are' : 'is'} hidden. Show ${n > 1 ? 'them' : 'it'}`;
}

function renderTabs() {
  const counts = { owned: 0, sold: 0, given_away: 0, wish: 0, all: S.games.length };
  for (const g of S.games) { if (!onCullList(g)) counts[status.statusOf(g.id)]++; }      // culled games are not counted on the Owned tab (the All tab still has them)
  for (const b of $$('#tabs button')) {
    const t = b.dataset.tab;
    b.setAttribute('aria-pressed', String(t === S.tab && !tops.isOpen()));
    b.querySelector('.n').textContent = counts[t];
  }
  // the same five as one button where the row is too narrow for them (1.47.0)
  const cur = $(`#tabs button[data-tab="${S.tab}"]`);
  if (cur) fill($('#tabPick'), cur.querySelector('svg').cloneNode(true), el('span', { text: cur.dataset.tip }), el('span', { class: 'n', text: String(counts[S.tab]) }), sortChevron());
}
$('#tabPick').addEventListener('click', (e) => openPop(e.currentTarget, 'Shelf', $$('#tabs button').map((b) => ({
  text: `${b.dataset.tip}  ${b.querySelector('.n').textContent}`, checked: b.dataset.tab === S.tab, onpick: () => b.click(),
}))));

// ---- small drop-down menus under a button (time, weight, rating, shelf tabs, display); same look as the sort menu ----
let popMenu = null, popBtn = null;
function closePop() {
  if (!popMenu) return;
  popMenu.remove(); popMenu = null;
  document.removeEventListener('pointerdown', onPopAway, true);
  document.removeEventListener('keydown', onPopKey, true);
}
const onPopAway = (e) => { if (popMenu && !popMenu.contains(e.target) && !popBtn?.contains(e.target)) closePop(); };
function onPopKey(e) {
  if (!popMenu) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const b = popBtn; closePop(); b?.focus(); return; }
  const items = [...popMenu.querySelectorAll('button')];
  const at = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
}
/** items: [{ text, checked, onpick, role }]. A second tap on the same button closes it. */
function openPop(btn, label, items) {
  const again = popMenu && popBtn === btn;
  closePop(); closeSortMenu();
  if (again) return;
  popBtn = btn;
  popMenu = el('div', { class: 'sortmenu', role: 'menu', 'aria-label': label },
    items.map((it) => el('button', { type: 'button', role: it.role || 'menuitemradio', 'aria-checked': String(!!it.checked), text: it.text,
      onclick: () => { closePop(); it.onpick(); } })));
  document.body.append(popMenu);
  const r = btn.getBoundingClientRect();
  popMenu.style.left = `${clamp(r.left, 8, innerWidth - popMenu.offsetWidth - 8)}px`;
  popMenu.style.top = `${r.bottom + 6}px`;
  popMenu.style.maxHeight = `${Math.max(160, innerHeight - r.bottom - 18)}px`;     // a long list (channels) scrolls
  (popMenu.querySelector('[aria-checked="true"]') || popMenu.querySelector('button')).focus();
  document.addEventListener('pointerdown', onPopAway, true);
  document.addEventListener('keydown', onPopKey, true);
}

function bars(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'ic bars'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = [6, 10, 14].map((h, i) => `<rect x="${1 + i * 5}" y="${15 - h}" width="4" height="${h}" rx="1.2" fill="currentColor" stroke="none" opacity="${i < n ? 1 : 0.28}"/>`).join('');
  return s;
}

/** Players, time and weight as three small groups: the "what can we play right now" controls. */
function tonightBar() {
  const a = S.adv;
  const setAdv = (k, v) => { S.adv = { ...S.adv, [k]: v }; applyFilter(); };
  const pv = a.players ? Number(a.players) : 0;
  const stepper = el('div', { class: 'tg stepper', role: 'group', 'aria-label': 'Players tonight', 'data-tip': 'Players tonight' },
    icon('players'),
    el('button', { type: 'button', class: 'sb', 'aria-label': 'Fewer players', disabled: !pv, onclick: () => setAdv('players', pv > 1 ? String(pv - 1) : '') }, '−'),
    el('output', { class: 'sv', 'aria-live': 'polite', text: pv ? String(pv) : 'Any' }),
    el('button', { type: 'button', class: 'sb', 'aria-label': 'More players', disabled: pv >= 10, onclick: () => setAdv('players', String(pv ? pv + 1 : 2)) }, '+'));
  // Time, weight and rating: one button each, showing the choice; a tap opens the choices (1.47.0, was a row of buttons each)
  const pill = (ic, name, key, opts) => {
    const cur = opts.find(([v]) => String(v) === String(a[key]));
    return el('button', {
      type: 'button', class: 'chip pill', 'aria-haspopup': 'menu', 'aria-pressed': String(!!cur), 'data-tip': name,
      'aria-label': `${name}: ${cur ? cur[2] : 'any'}. Change`,
      onclick: (e) => openPop(e.currentTarget, name, [
        { text: 'Any', checked: !cur, onpick: () => setAdv(key, '') },
        ...opts.map(([v, , tip]) => ({ text: tip, checked: cur?.[0] === v, onpick: () => setAdv(key, String(v)) })),
      ]),
    }, icon(ic), el('span', { class: 'lab', text: `${name}: ` }), el('span', { text: cur ? cur[1] : 'Any' }), sortChevron());
  };
  const timeG = pill('clock', 'Time', 'minutes', [[15, '15′', 'Up to 15 minutes'], [30, '30′', 'Up to 30 minutes'], [60, '1h', 'Up to 1 hour'], [120, '2h', 'Up to 2 hours']]);
  const weightG = pill('heavy', 'Weight', 'band', [['light', 'Light', 'Light'], ['medium', 'Medium', 'Medium'], ['heavy', 'Heavy', 'Heavy']]);
  const rateG = pill('star', 'Rating', 'rating', [['5', '5★', 'Rated 5 stars'], ['4', '4★+', 'Rated 4 stars or more'], ['3', '3★+', 'Rated 3 stars or more'], ['none', 'Unrated', 'Not rated yet']]);
  return el('div', { class: 'tonight' }, stepper, timeG, weightG, rateG);
}

function renderChips() {
  const host = $('#chips');
  closePop();
  // left: what to filter by (scrolls sideways when narrow); right: more filters, sort and add, always in view (1.47.0)
  const active = S.chips.size || ['players', 'minutes', 'band', 'rating'].some((k) => S.adv[k]) || advCount();
  fill(host, el('div', { class: 'chips-main' },
    tonightBar(),
    ...CHIPS.map((c) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(S.chips.has(c.id)), 'aria-label': c.label, 'data-tip': c.label,
      onclick: () => { S.chips.has(c.id) ? S.chips.delete(c.id) : S.chips.add(c.id); if (c.id === 'cull' && S.chips.has('cull') && S.tab !== 'all') S.tab = 'owned'; applyFilter(); },
    }, icon(c.icon), el('span', { class: 'lab', text: c.label }))),
    active ? el('button', { type: 'button', class: 'chip clear', 'aria-label': 'Clear all filters', 'data-tip': 'Clear all filters', onclick: () => $('#emptyReset').click() },
      el('span', { text: 'Clear' })) : null),
  el('div', { class: 'chips-end' },
    el('button', { type: 'button', class: 'chip sortbtn', 'aria-haspopup': 'menu', 'aria-label': `Sort order: ${SORT_SHORT[S.sort]}. Change`, 'data-tip': `Sort: ${SORT_SHORT[S.sort]}`, onclick: (e) => openSortMenu(e.currentTarget) },
      icon('sort'), el('span', { class: 'lab', text: 'Sort: ' }), el('span', { class: 'sortval', text: SORT_SHORT[S.sort] }), sortChevron()),
    el('button', { type: 'button', class: 'chip more', 'aria-label': 'More filters', 'data-tip': 'More filters', onclick: openFilters },
      icon('sliders'), el('span', { class: 'lab', text: 'More filters' }), advCount() ? el('b', { text: String(advCount()) }) : null),
    ...(!isSimple() && lookupOn ? [el('button', { type: 'button', class: 'chip add', 'data-tip': 'Add a game', 'aria-label': 'Add a game', onclick: openWishAdd }, icon('plus'), el('span', { class: 'lab', text: 'Add a game' }))] : [])));
  const main = host.querySelector('.chips-main');
  main.addEventListener('scroll', fadeChips, { passive: true });
  fadeChips();
}
/** A soft fade on the side of the filter chips where more are hidden, so it is clear the row scrolls. */
function fadeChips() {
  const m = $('#chips .chips-main');
  if (!m) return;
  m.classList.toggle('more-right', m.scrollLeft + m.clientWidth < m.scrollWidth - 2);
  m.classList.toggle('more-left', m.scrollLeft > 2);
}
addEventListener('resize', debounce(fadeChips, 100));

// ---- sort menu ----
function sortChevron() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<path d="M7 10l5 5 5-5"/>';
  return s;
}
function setSort(v) {
  if (v === S.sort) return;
  S.sort = v;
  if (v === 'shuffle') S.shuffleSeed = Math.random();
  applyFilter();                                    // keeps you on the same game
}
let sortMenu = null;
function closeSortMenu() {
  if (!sortMenu) return;
  sortMenu.remove(); sortMenu = null;
  document.removeEventListener('pointerdown', onSortAway, true);
  document.removeEventListener('keydown', onSortKey, true);
}
const onSortAway = (e) => { if (sortMenu && !sortMenu.contains(e.target) && !e.target.closest?.('.sortbtn')) closeSortMenu(); };
function onSortKey(e) {
  if (!sortMenu) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const b = $('.sortbtn'); closeSortMenu(); b?.focus(); return; }
  const items = [...sortMenu.querySelectorAll('button')];
  const at = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
}
function openSortMenu(btn) {
  if (sortMenu) { closeSortMenu(); return; }
  sortMenu = el('div', { class: 'sortmenu', role: 'menu', 'aria-label': 'Sort order' },
    SORTS.map(([v, t], i) => el('button', {
      type: 'button', role: 'menuitemradio', 'aria-checked': String(v === S.sort), text: t,
      class: i === 5 ? 'first-of-group' : '',
      onclick: () => { closeSortMenu(); setSort(v); },
    })));
  document.body.append(sortMenu);
  const r = btn.getBoundingClientRect();
  const w = sortMenu.offsetWidth;
  sortMenu.style.left = `${clamp(r.left, 8, innerWidth - w - 8)}px`;
  sortMenu.style.top = `${r.bottom + 6}px`;
  (sortMenu.querySelector('[aria-checked="true"]') || sortMenu.querySelector('button')).focus();
  document.addEventListener('pointerdown', onSortAway, true);
  document.addEventListener('keydown', onSortKey, true);
}

const openHowTo = () => openSettings('howto');

// add a game that is not in the data yet (to your shelf, or to the wish list)
const parseBgg = (s) => (s.match(/boardgame(?:expansion)?\/(\d+)/i) || s.match(/^\s*(\d{1,7})\s*$/) || [])[1] || '';
// ---- automatic lookup (needs serve.py, which start.bat and run.bat run; a plain web server or a hosted copy has no lookup) ----
let lookupOn = false, lookupAt = 0, canSend = false, syncOn = false;   // canSend: the server lets this device use Send to client; syncOn: the shelf is kept on the server
let lockSet = false;                                              // the helper has an edit lock (1.60.0)
async function lookupAvailable() {
  try { const r = await fetch('api/ping', { cache: 'no-store', signal: AbortSignal.timeout(2500) }); const j = r.ok ? await r.json() : {}; lookupOn = j.lookup === true; canSend = lookupOn && (j.send === true || (j.send === undefined && onServer())); } catch { lookupOn = false; canSend = false; }
  for (const c of $$('.cupbtn')) c.hidden = !lookupOn;            // the Trophy Shelf is kept by the helper (1.62.0)
  if (!lookupOn) tops.closeTops();
  lookupAt = Date.now();
  return lookupOn;
}
/** Asks the helper again (at start, and when you come back to the tab) and repaints what depends on it if the answer changed.
 *  Without the helper there is no "Add a game": a hosted copy or a phone is for viewing, rating and restoring. */
async function syncLookup(force = false) {
  if (!force && Date.now() - lookupAt < 15000) return;
  const was = lookupOn;
  await lookupAvailable();
  if (was === lookupOn || !document.documentElement.dataset.ready) return;
  renderChips();
  if ($('#settings').open) renderSettings();
  if (!detail.isOpen() && !document.querySelector('dialog[open]')) applyFilter();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncLookup(); });
window.addEventListener('focus', () => syncLookup());
const apiGet = async (path) => {
  const r = await fetch(`api/${path}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Lookup failed (${r.status})`);
  return r;
};
/** An error for the Add window: the helper's own plain sentences are shown as they are, raw errors get "Please try again." */
const tryAgain = (m) => (/[.!?]$/.test(m || '') ? m : `${m || 'That did not work'}. Please try again.`);
const asFile = async (url, name) => { const b = await (await apiGet(`image?url=${encodeURIComponent(url)}`)).blob(); return new File([b], name, { type: b.type || 'image/jpeg' }); };
const inList = (bgg) => S.games.find((g) => g.bgg && String(g.bgg) === String(bgg));

/** Save a new game, as owned or as a wish. Returns its id. */
async function saveNewGame({ title, bgg = '', note = '', info = null }, as) {
  const id = await status.addWish({ title, bgg, note: as === 'wish' ? note : '', info });
  if (as === 'owned') await status.set(id, 'owned');
  return id;
}

function finishAdd(id, text, as) {
  $('#wishAdd').close(); tops.closeTops();
  S.tab = as === 'owned' ? 'owned' : 'wish'; S.chips.clear(); S.q = ''; searchInput.value = '';
  S.adv = { ...ADV0 };
  applyFilter(id);
  toast(text, 5000);
}

/** "Add it as: Owned | Wish list". Starts on Wish list only when you are looking at the wish list. */
function asPicker(onPick) {
  let val = S.tab === 'wish' ? 'wish' : 'owned';
  const btns = [['owned', 'Owned'], ['wish', 'Wish list']].map(([v, l]) => el('button', { type: 'button', 'aria-pressed': String(v === val), text: l,
    onclick: () => { val = v; btns.forEach((b, i) => b.setAttribute('aria-pressed', String(['owned', 'wish'][i] === val))); onPick(val); } }));
  const node = el('div', { class: 'field' }, el('span', { class: 'lbl', text: 'Add it as' }), el('div', { class: 'seg', role: 'group', 'aria-label': 'Add it as' }, ...btns));
  return { node, get: () => val };
}

/** Videos for a game from your channels (1.67.0): YouTube's search, then each channel it had nothing from. onStep(done, total) while it runs.
 *  quick: only YouTube's search, for adding many games at once. */
async function findVideos(name, { quick = false, onStep = null } = {}) {
  const path = `videos?q=${encodeURIComponent(name)}`;
  const timer = !quick && onStep ? setInterval(async () => {
    try { const s = await (await apiGet(`${path}&status=1`)).json(); if (s.total) onStep(s.done, s.total); } catch { /* only the counter */ }
  }, 1000) : 0;
  try { return await (await apiGet(quick ? `${path}&quick=1` : path)).json(); } finally { clearInterval(timer); }
}
/** The box cover, a photo and how-to videos for a game from the lookup `d`. Returns what was found. */
async function fetchExtras(id, d, how = {}) {
  const got = [];
  const jobs = [
    d.cover ? asFile(d.cover, 'cover.jpg').then((f) => media.setCover(id, f)).then(() => got.push('box cover')) : null,
    d.photo?.url ? asFile(d.photo.url, 'bgg-photo.jpg').then((f) => media.addPhotos(id, [f])).then((r) => { if (r.added.length) got.push('a photo'); }) : null,
    findVideos(d.name, how).then(async (v) => {
      let n = 0;
      await media.noteVideoSecs(id, Object.fromEntries([...(v.howto || []), ...(v.review || [])].filter((x) => x.secs).map((x) => [x.id, x.secs])));   // lengths (1.58.4)
      for (const x of media.pickNewVideos(id, [], [...(v.howto || []), ...(v.review || [])])) {   // up to VIDEO_LIMIT (50), plus new channels
        try { await media.addVideo(id, `https://www.youtube.com/watch?v=${x.id}`, { title: x.title, channel: x.channel, published: x.published_at }); n++; } catch { /* already there */ }
      }
      if (n) got.push(`${n} video${n > 1 ? 's' : ''}`);
    }),
  ].filter(Boolean).map((p) => p.catch(() => null));
  await Promise.all(jobs);
  return got;
}
const detailsOf = (d) => ({
  year: d.year, players: d.players, minutes: d.minutes, minage: d.minage, weight: d.weight, short: d.short, desc: d.desc,
  types: d.types, categories: d.categories, mechanisms: d.mechanisms, designers: d.designers, publishers: d.publishers,
});

/** Add games from a BoardGameGeek collection file (the CSV or a saved page), already read (1.49.2). */
function addFromCollection(coll) {
  if (isSimple()) return;
  $('#wishAdd').close();
  openBggCollection({
    back: () => openWishAdd(),
    lookupOn: lookupAvailable,
    find: (bgg) => inList(bgg),
    ratingOf: (id) => status.ratingOf(id), playsOf: (id) => status.playsOf(id),
    addGames: (items) => status.addGames(items),
    fillBlanks: (entries) => status.fillBlanks(entries),
    afterAdd: (ids, text) => { S.tab = 'all'; S.chips.clear(); S.q = ''; searchInput.value = ''; S.adv = { ...ADV0 }; applyFilter(null); toast(text, 6000); },
    enrich: async (ids, progress, stopped) => {
      let done = 0;
      for (const [i, id] of ids.entries()) {
        if (stopped()) break;
        const g = S.byId.get(id);
        if (!g?.bgg) continue;
        progress(i + 1, g.title);
        try {
          const d = await (await apiGet(`game?id=${g.bgg}`)).json();
          await status.setInfo(id, detailsOf(d));
          await fetchExtras(id, d, { quick: true });
          done++;
        } catch (e) { console.warn(g.title, e); }
        await new Promise((r) => setTimeout(r, 400));
      }
      return done;
    },
  }, coll);
}

async function addFromBgg(bggId, note, setMsg, as) {
  const have = inList(bggId);
  if (have) { $('#wishAdd').close(); toast(`${have.title} is already in your list.`, 4500); S.tab = 'all'; applyFilter(have.id); goToGame(have.id); return; }
  setMsg('Getting the details from BoardGameGeek…');
  const d = await (await apiGet(`game?id=${bggId}`)).json();
  const info = {
    year: d.year, players: d.players, minutes: d.minutes, minage: d.minage, weight: d.weight, short: d.short, desc: d.desc,
    types: d.types, categories: d.categories, mechanisms: d.mechanisms, designers: d.designers, publishers: d.publishers,
  };
  const id = await saveNewGame({ title: d.name, bgg: d.id, note, info }, as);
  setMsg('Getting the box cover, a photo and videos…');
  const got = ['details', ...(await fetchExtras(id, d, { onStep: (n, of) => setMsg(`Looking for videos in your channels: ${n} of ${of}…`) }))];
  finishAdd(id, `Added ${d.name} with ${got.join(', ').replace(/, ([^,]*)$/, ' and $1')}`, as);
}

async function openWishAdd() {
  if (isSimple()) return;
  if (!(await lookupAvailable())) { renderChips(); toast('The lookup helper is not running, so games cannot be added right now.', 6000); openHowTo(); return; }       // it was running when the button was drawn
  const q = el('input', { id: 'w_q', type: 'text', maxlength: 300, placeholder: 'Paste a BoardGameGeek link, e.g. boardgamegeek.com/boardgame/…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'BoardGameGeek link' });
  const note = el('input', { id: 'w_note2', type: 'text', maxlength: 200, placeholder: 'Price, shop, who recommended it', autocomplete: 'off', 'aria-label': 'Note' });
  const noteField = el('div', { class: 'field' }, el('label', { for: 'w_note2', text: 'Note (optional)' }), note);
  const as = asPicker((v) => { noteField.hidden = v === 'owned'; });
  noteField.hidden = as.get() === 'owned';
  const msg = el('p', { class: 'form-msg', role: 'status' });
  const go = el('button', { class: 'btn accent', type: 'submit', text: 'Add game' });
  let busy = false;
  const setMsg = (t, err = false) => { msg.textContent = t; msg.classList.toggle('err', err); };
  const lock = (on) => { busy = on; go.disabled = on; };
  const pick = async (bggId) => {
    lock(true);
    try { await addFromBgg(bggId, note.value.trim(), setMsg, as.get()); }
    catch (e) { lock(false); setMsg(tryAgain(e.message), true); }
  };
  // a whole collection, on the same page (1.49.2): the CSV or a saved collection page from BoardGameGeek
  const file = el('input', { type: 'file', accept: '.csv,.html,.htm,text/csv,text/html', hidden: true });
  const collMsg = el('p', { class: 'form-msg', role: 'status' });
  const choose = el('button', { class: 'btn ghost', type: 'button', text: 'Choose a CSV or saved page…', onclick: () => file.click() });
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    choose.disabled = true; collMsg.textContent = ''; collMsg.classList.remove('err');
    try { addFromCollection(await readCollectionFile(f)); }
    catch (e) { collMsg.textContent = e.message || 'That did not work.'; collMsg.classList.add('err'); }
    finally { choose.disabled = false; }
  });
  const collSec = el('div', { class: 'field wish-more' },
    el('span', { class: 'lbl', text: 'Or add a whole BoardGameGeek collection' }),
    el('div', { class: 'btns' }, choose),
    el('p', { class: 'quiet', style: 'margin:6px 0 0', text: 'On your collection page on BoardGameGeek, click "Download board games: all" (you need to be logged in) and choose that .csv file. A page saved with Ctrl+S also works, up to 300 games. Your ratings and play counts come along, and you pick which games to add.' }),
    file, collMsg);
  const form = el('form', { class: 'wishform' },
    el('div', { class: 'field' }, el('label', { for: 'w_q', text: 'BoardGameGeek link' }), el('div', { class: 'row-inline' }, q, go),
      el('p', { class: 'quiet', style: 'margin:6px 0 0' }, 'Find the game on ',
        el('a', { href: 'https://boardgamegeek.com', target: '_blank', rel: 'noopener noreferrer', text: 'BoardGameGeek' }),
        ', copy the address of its page and paste it here.')),
    as.node, noteField, msg,
    collSec,
    el('div', { class: 'bgg-row', style: 'margin-top:12px' }, el('small', { class: 'quiet-note', text: 'Game details, covers and photos come from BoardGameGeek.' })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const text = q.value.trim();
    if (!text) { setMsg('Paste the game\u2019s BoardGameGeek link first.', true); q.focus(); return; }
    const direct = parseBgg(text);
    if (direct && /boardgamegeek/i.test(text)) { pick(direct); return; }
    setMsg('That is not a BoardGameGeek game link. It looks like boardgamegeek.com/boardgame/123456/name.', true); q.focus();
  });
  $('#wishAddBody').replaceChildren(form);
  $('#wishAdd').showModal();
  q.focus();
}

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  tops.closeTops();
  S.tab = b.dataset.tab;
  applyFilter(null);
});
$('#hiddenNote').addEventListener('click', () => { S.chips.add('cull'); if (S.tab !== 'all') S.tab = 'owned'; applyFilter(); });
$('#welcomeHow').addEventListener('click', openHowTo);
/** Client side of Send to client. An empty shelf turns editing on by itself; a shelf with games asks for it first. */
async function getShelfFromServer() {
  if (isSimple()) {
    if (S.games.length) { toast('Allow editing first (the lock at the top), then try again.', 6000); return; }
    if (!(await editForEmpty())) return;
  }
  try { await getFromServer({ askImport, banner, toast }); } catch (e) { toast(`Could not get the shelf from the server: ${e.message || 'unknown error'}`, 9000); }
}
$('#welcomePC').addEventListener('click', getShelfFromServer);
$('#welcomeImport').addEventListener('click', async () => {
  if (!(await editForEmpty())) return;                         // a shelf with nothing on it has nothing to protect, and an import needs editing on
  $('#welcomeFile').click();
});
$('#welcomeFile').addEventListener('change', async () => { const files = [...$('#welcomeFile').files]; $('#welcomeFile').value = ''; if (files.length && await editForEmpty()) askImport(files); });
$('#welcomeSample').addEventListener('click', async () => {
  const btn = $('#welcomeSample'), note = $('#welcomeNote');
  if (!(await editForEmpty())) return;                         // the sample is for trying the app out, which needs editing on
  for (const b of $$('#welcome button')) b.disabled = true;
  try {
    await library.loadSample((t) => { note.textContent = t; });
    location.reload();
  } catch (e) {
    note.textContent = e.message || 'The sample could not be loaded.';
    for (const b of $$('#welcome button')) b.disabled = false;
  }
});
$('#emptyReset').addEventListener('click', () => {
  S.chips.clear(); S.adv = { ...ADV0 }; S.q = ''; $('#searchInput').value = '';
  applyFilter(null);
});

// search
const searchBox = $('#search'), searchInput = $('#searchInput');
function openSearch(open) {
  searchBox.classList.toggle('open', open);
  if (open) searchInput.focus(); else if (tops.isOpen()) { searchInput.value = ''; tops.searchTops(''); searchInput.blur(); } else { searchInput.value = ''; if (S.q) { S.q = ''; applyFilter(); } searchInput.blur(); }
}
$('#searchBtn').addEventListener('click', () => openSearch(!searchBox.classList.contains('open')));
searchInput.addEventListener('input', debounce(() => { if (tops.isOpen()) { tops.searchTops(searchInput.value.trim()); return; } S.q = norm(searchInput.value.trim()); applyFilter(null); }, 120));
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); openSearch(false); }
  if (e.key === 'Enter') { searchInput.blur(); $(tops.isOpen() ? '#tops' : '#stage').focus(); }
});

// advanced filters dialog
function select(label, key, options, current) {
  const sel = el('select', { id: `f_${key}` }, el('option', { value: '', text: 'Any' }), options.map(([v, t]) => el('option', { value: v, text: t, selected: String(v) === String(current) })));
  return el('div', { class: 'field' }, el('label', { for: `f_${key}`, text: label }), sel);
}
function openFilters() {
  const body = $('#filtersBody');
  const types = [...new Set(S.games.flatMap((g) => g.types))].sort();
  const mechCount = new Map();
  S.games.forEach((g) => g.mechanisms.forEach((m) => mechCount.set(m, (mechCount.get(m) || 0) + 1)));
  const mechs = [...mechCount].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).filter(([, n]) => n >= 3).map(([m, n]) => [m, `${m} (${n})`]);
  const fr = [...new Set(S.games.map((g) => g.franchise).filter(Boolean))].sort().map((f) => [f, f]);
  const a = S.adv;
  const sortSel = el('select', { id: 'f_sort' }, SORTS.map(([v, t]) => el('option', { value: v, text: t, selected: v === S.sort })));
  body.replaceChildren(
    el('div', { class: 'grid2 keep' },
      select('Players', 'players', [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, n === 1 ? '1 (solo)' : String(n)]), a.players),
      select('Time available', 'minutes', [[15, 'Up to 15 minutes'], [30, 'Up to 30 minutes'], [60, 'Up to 1 hour'], [90, 'Up to 90 minutes'], [120, 'Up to 2 hours']], a.minutes)),
    el('div', { class: 'grid2 keep' },
      select('Weight', 'band', [['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy']], a.band),
      select('Your rating', 'rating', [['5', '5 stars'], ['4', '4 stars or more'], ['3', '3 stars or more'], ['2', '2 stars or more'], ['none', 'Not rated yet']], a.rating)),
    el('div', { class: 'grid2 keep' },
      select('Type', 'type', types.map((t) => [t, t]), a.type),
      select('Mechanism', 'mechanism', mechs, a.mechanism)),
    el('div', { class: 'grid2 keep' },
      select('Series', 'franchise', fr, a.franchise),
      select('Copy', 'copy', [['genuine', 'Genuine'], ['bootleg', 'Bootleg'], ['pnp', 'Print & play'], ['notgenuine', 'Bootleg or print & play']], a.copy)),
    el('div', { class: 'field' }, el('label', { for: 'f_sort', text: 'Order' }), sortSel),
    el('div', { class: 'btns' },
      el('button', { class: 'btn accent', type: 'button', onclick: () => {
        S.adv = { players: $('#f_players').value, minutes: $('#f_minutes').value, band: $('#f_band').value, rating: $('#f_rating').value, type: $('#f_type').value, mechanism: $('#f_mechanism').value, franchise: $('#f_franchise').value, copy: $('#f_copy').value };
        S.sort = $('#f_sort').value;
        if (S.sort === 'shuffle') S.shuffleSeed = Math.random();
        $('#filters').close();
        applyFilter();
      }, text: 'Show games' }),
      el('button', { class: 'btn ghost', type: 'button', onclick: () => {
        S.adv = { ...ADV0 }; S.sort = 'az'; $('#filters').close(); applyFilter();
      }, text: 'Reset' })));
  $('#filters').showModal();
}

// ---------------------------------------------------------------------------
// detail wiring
// ---------------------------------------------------------------------------
const focusCard = () => (S.view === 'wall' ? wall.els.get(S.wallOpen)?.querySelector('.art') : S.view === 'spines' ? spines.els[S.wallOpen] : cf.els.get(cf.index));
const detailDeps = {
  byId: (id) => S.byId.get(id),
  games: () => S.games,
  focusCard,
  jump(id) {
    detail.closeDetail({ focusCard });
    goToGame(id);
    setTimeout(() => cf && openCurrent(), 450);
  },
  onClosed() { if (S.dirty) applyFilter(); },
  onRemoved() { detail.closeDetail({}); },
  lookupOn: () => lookupOn,                                        // is the helper (BGG and YouTube lookup) running
  findVideos: (name, onStep) => findVideos(name, { onStep }),
  // Similar tab (1.53.2): fetch BGG details (mechanisms, weight...) for a game added without them, such as from a collection CSV
  getDetails: async (id) => {
    const g = S.byId.get(id);
    const bgg = g?.bgg && typeof g.bgg === 'object' ? g.bgg.id : g?.bgg;
    if (!bgg) throw new Error('This game has no BoardGameGeek link.');
    const d = await (await apiGet(`game?id=${bgg}`)).json();
    await status.setInfo(id, detailsOf(d));
    await fetchExtras(id, d, { quick: true });
  },
  findApps: async (title, bgg) => (await apiGet(`apps?q=${encodeURIComponent(title)}&bgg=${encodeURIComponent((bgg && typeof bgg === 'object' ? bgg.id : bgg) || '')}`)).json(),   // game data keeps bgg as { id, url }   // 1.50.0
  videoDate: async (id) => ((await (await apiGet(`videodate?id=${encodeURIComponent(id)}`)).json()).published || ''),   // 1.49.8
};
function openCurrent() {
  const g = S.list[cf.index];
  if (g) { S.wallOpen = cf.index; detail.openDetail(g, detailDeps, focusCard()); }
}
function openFromWall(i, art) {
  const g = S.list[i];
  if (!g) return;
  S.wallOpen = i;
  cf.goTo(i, { jump: true });                       // the carousel stays on this game for when you switch back
  detail.openDetail(g, detailDeps, art);
}
function goToGame(id) {
  tops.closeTops();
  if (!S.list.some((g) => g.id === id)) {
    S.tab = 'all'; S.chips.clear(); S.q = ''; searchInput.value = '';
    S.adv = { ...ADV0 };
    applyFilter(id);
  }
  const i = S.list.findIndex((g) => g.id === id);
  if (i >= 0) { cf.goTo(i); if (S.view === 'wall') wall.scrollToIndex(i); if (S.view === 'spines') spines.scrollToIndex(i); }
}

// ---------------------------------------------------------------------------
// pick a game to play
// ---------------------------------------------------------------------------
// "What should we play?" (1.54.0): a full-screen stage. The choices sit on top; Roll the dice plays a short film in
// pickstage.js (a spinning ring of covers, then a dramatic reveal). "Not tonight" (or "Not today") leaves a game out for 8 hours.
const pickVeto = new Map();                       // game id -> when it was turned down
const VETO_MS = 8 * 3600 * 1000;
$('#pick').addEventListener('close', () => { stopPick(); $('#pick').classList.remove('picked'); });
$('#pickBtn').addEventListener('click', () => {
  const body = $('#pickBody');
  const state = { players: '', minutes: '', band: '', coop: false };
  const stage = el('div', { class: 'pk-stage' });
  const opt = (label, key, val) => {
    const b = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(state[key] === val), text: label, onclick: () => { state[key] = val; $$(`[data-k="${key}"]`, body).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); } });
    b.dataset.k = key; return b;
  };
  const group = (title, key, opts) => el('div', { class: 'field' }, el('span', { class: 'lbl', text: title }), el('div', { class: 'opts' }, opts.map(([l, v]) => opt(l, key, v))));
  let rolling = false;
  const open = (g) => {
    $('#pick').close();
    S.tab = 'owned';
    goToGame(g.id);
    const i = S.list.findIndex((x) => x.id === g.id);
    if (i >= 0) openFromWall(i, null);
  };
  const find = async () => {
    if (rolling) return;
    const now = Date.now();
    let pool = S.games.filter((g) => status.statusOf(g.id) === 'owned' && !status.isCull(g.id)        // never suggests a game on its way out
      && !(now - (pickVeto.get(g.id) || 0) < VETO_MS));
    if (state.players) pool = pool.filter((g) => g.players[0] <= +state.players && g.players[1] >= +state.players);
    if (state.minutes) pool = pool.filter((g) => g.minutes[1] <= +state.minutes);
    if (state.band) pool = pool.filter((g) => g.weight >= BANDS[state.band][0] && g.weight < BANDS[state.band][1]);
    if (state.coop) pool = pool.filter((g) => g.mechanisms.includes('Cooperative Game'));
    $('#pick').classList.add('picked');
    if (!pool.length) {
      stage.replaceChildren(el('div', { class: 'pk-empty' }, el('p', { text: 'Nothing on your shelf fits.' }), el('p', { class: 'quiet', text: 'Try more time, or leave a choice on Any.' }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Change choices', onclick: () => { $('#pick').classList.remove('picked'); stage.replaceChildren(); } })));
      return;
    }
    const alt = pool.filter((g) => g.id !== S.lastPick);
    const g = (alt.length ? alt : pool)[Math.floor(Math.random() * (alt.length || pool.length))];
    S.lastPick = g.id;
    rolling = true;
    try {
      await playPick(stage, {
        g, pool,
        coverOf: (x) => images.getUrl('cover', x),
        meta: [playersText(g.players), g.minutes?.[1] ? `${fmtRange(g.minutes[0], g.minutes[1])} min` : '', g.weight > 0 ? detail.weightWord(g.weight) : ''].filter(Boolean).join(' · '),
        fits: pool.length > 1 ? `${pool.length - 1} other${pool.length > 2 ? 's' : ''} would fit too` : 'The only one that fits',
        onOpen: () => open(g),
        onAgain: () => find(),
        onChange: () => { $('#pick').classList.remove('picked'); stage.replaceChildren(); },
        onVeto: pool.length > 1 ? () => { pickVeto.set(g.id, Date.now()); toast(`${g.title} is out for ${when()}`, 2500); find(); } : null,
      });
    } finally { rolling = false; }
  };
  const go = el('button', { class: 'btn accent pk-go', type: 'button', onclick: () => find() }, icon('played'), el('span', { text: 'Roll the dice' }));
  body.replaceChildren(
    el('div', { class: 'pk-setup' },
      el('div', { class: 'grid2' },
        group('Players', 'players', [['Any', ''], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5+', '5']]),
        group('Time', 'minutes', [['Any', ''], ['30 min', '30'], ['1 hour', '60'], ['2 hours', '120']])),
      el('div', { class: 'grid2' },
        group('Weight', 'band', [['Any', ''], ['Light', 'light'], ['Medium', 'medium'], ['Heavy', 'heavy']]),
        group('Style', 'coop', [['Any', false], ['Co-op only', true]])),
      go),
    stage);
  $('#pick').style.removeProperty('--pk-c1');
  $('#pick').showModal();
});

// ---------------------------------------------------------------------------
// banner (image loading / updates)
// ---------------------------------------------------------------------------
function banner(text, progress, action) {
  const b = $('#banner');
  if (text == null) { b.hidden = true; return; }
  b.hidden = false;
  fill(b, el('span', { text }),
    progress != null ? el('span', { class: 'bar' }, el('i', { style: `width:${Math.round(progress * 100)}%` })) : null,
    action ? el('button', { class: 'btn ghost', type: 'button', text: action.label, onclick: action.fn, style: 'padding:5px 12px' }) : null);
}

// ---------------------------------------------------------------------------
// settings: backup, sync, images, about
// ---------------------------------------------------------------------------
$('#appVer').textContent = `v${APP_VERSION}`;
$('#appVer').title = `App version ${APP_VERSION}, built ${APP_BUILD_DATE}`;

const statsApi = { statusOf: (id) => status.statusOf(id), isCull: (id) => status.isCull(id), cullReasonOf: (id) => status.cullReasonOf(id), ratingOf: (id) => status.ratingOf(id), playsOf: (id) => status.playsOf(id), lastPlayed: (id) => status.lastPlayed(id) };
const showStats = () => openSettings('glance');
function paintSound() {
  const on = soundOn(), b = $('#soundBtn');
  $('#soundUse').setAttribute('href', on ? '#i-sound_on' : '#i-sound_off');
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? 'Sound is on. Tap to turn it off' : 'Sound is off. Tap to turn it on');
  b.setAttribute('data-tip', on ? 'Sound on' : 'Sound off');
}
function toggleSound() {
  setSound(!soundOn());
  paintSound();
  if (soundOn()) sfx('tick');
  toast(soundOn() ? 'Sound is on' : 'Sound is off', 2000);
}
$('#soundBtn').addEventListener('click', toggleSound);
// ---- full screen (fullscreen.js): header button and F; on phones the first tap goes full screen ----
function paintFs() {
  const on = fullscreen.isFull(), b = $('#fsBtn');
  $('#fsUse').setAttribute('href', on ? '#i-fs_off' : '#i-fs_on');
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? 'Full screen is on. Tap to leave it' : 'Full screen');
  b.setAttribute('data-tip', on ? 'Leave full screen' : 'Full screen');
}
$('#fsBtn').hidden = !fullscreen.init(paintFs);                 // hidden where pages cannot go full screen (iPhone)
$('#fsBtn').addEventListener('click', (e) => { e.stopPropagation(); fullscreen.toggle(); });
// ---- Display (1.47.0): effects, full screen and sound share one button; the three buttons stay (hidden) and keep their logic and keys ----
$('#dispBtn').addEventListener('click', (e) => openPop(e.currentTarget, 'Display', [
  { role: 'menuitemcheckbox', checked: fxOn(), text: REDUCED.matches ? 'Cinematic effects: off (this device asks for less motion)' : `Cinematic effects: ${fxOn() ? 'on' : 'off'}`, onpick: () => { if (!REDUCED.matches) $('#fxBtn').click(); } },
  ...(fullscreen.supported() ? [{ role: 'menuitemcheckbox', checked: fullscreen.isFull(), text: `Full screen: ${fullscreen.isFull() ? 'on' : 'off'}  (F)`, onpick: () => fullscreen.toggle() }] : []),
  { role: 'menuitemcheckbox', checked: soundOn(), text: `Sound: ${soundOn() ? 'on' : 'off'}  (M)`, onpick: () => $('#soundBtn').click() },
]));
paintFs();
paintSound();
// the cinema camera: cinematic effects (the pull-out, the tilt, the star drop, confetti) on or off
function paintFx() {
  const on = fxOn(), b = $('#fxBtn');
  $('#fxUse').setAttribute('href', on ? '#i-cine_on' : '#i-cine_off');
  b.setAttribute('aria-pressed', String(on));
  b.disabled = REDUCED.matches;
  const tip = REDUCED.matches ? 'Cinematic effects are off: this device asks for less motion' : on ? 'Cinematic effects on' : 'Cinematic effects off';
  b.setAttribute('data-tip', tip);
  b.setAttribute('aria-label', REDUCED.matches ? tip : on ? 'Cinematic effects are on. Tap to turn them off' : 'Cinematic effects are off. Tap to turn them on');
}
$('#fxBtn').addEventListener('click', () => {
  setFx(!fxOn());
  paintFx();
  toast(fxOn() ? 'Cinematic effects are on' : 'Cinematic effects are off', 2200);
});
paintFx();

const SHORTCUTS = [
  [['←', '→'], 'Browse the carousel'], [['PgUp', 'PgDn'], 'Jump ten games'], [['Home', 'End'], 'First or last game'],
  [['Enter'], 'Open the game'], [['/'], 'Search'], [['T'], 'The Trophy Shelf: top lists from your YouTube channels'], [['V'], 'Next view: carousel, wall, spine shelf'],
  [['1', '2', '3', '4', '5'], 'Owned, Sold, Given away, Wish, All'], [['P'], 'Pick a game to play'],
  [['S'], 'Collection at a glance'], [['M'], 'Sound on or off (the speaker at the top)'], [['F'], 'Full screen on or off'], [['?'], 'This list'], [['Esc'], 'Close whatever is open'],
];
const showKeys = () => openSettings('keys');
function renderKeys(body) {
  fill(body,
    el('div', { class: 'kbd-row' }, ...SHORTCUTS.flatMap(([keys, text]) => [el('div', {}, ...keys.map((k) => el('kbd', { text: k }))), el('span', { text })])),
    el('p', { class: 'sline', text: isSimple() ? 'On a phone: swipe the game page down to close it.' : 'On a phone: press and hold a game for quick actions, and swipe the game page down to close it.' }));
}

// ---- the menu: one window with tabs ----
const SETTINGS_TABS = [['backup', 'Backup and sync'], ['glance', 'At a glance'], ['howto', 'How to use'], ['keys', 'Shortcuts'], ['about', 'About'], ['channels', 'YouTube channels'], ['updates', 'Update']];
/** News for the Update tab (1.49.2), newest first: [version, date, text]. Keep each one short, and only the latest 5
 *  (1.53.4): drop the oldest when adding one. The full history is in CHANGELOG.md. */
const UPDATES_MAX = 5;
const UPDATES = [
  ['1.68.0', '29/dec/2026', 'The Trophy Shelf now searches your channels for ranking and tier list videos too, with a new Rankings choice under Topic.'],
  ['1.67.1', '29/dec/2026', 'A game can now get up to 50 videos from a search, up from 30.'],
  ['1.67.0', '29/dec/2026', 'Finding videos for a game now also looks inside each of your YouTube channels, so older videos are no longer missed. It takes a little longer and shows how far it is.'],
  ['1.66.1', '29/dec/2026', 'The Trophy Shelf video window closes by itself when the video ends.'],
  ['1.66.0', '29/dec/2026', 'Trophy Shelf History also shows videos you have not finished, with how much is left. Open one and it continues where you stopped.'],
  ['1.65.2', '29/dec/2026', 'On the Trophy Shelf, the video window now fills the whole screen.'],
  ['1.65.1', '29/dec/2026', 'Watched ticks and History now reach all your devices in view only too.'],
  ['1.65.0', '29/dec/2026', 'New History filter on the Trophy Shelf: the last 10 videos you watched, newest first.'],
  ['1.64.4', '29/dec/2026', 'Trophy Shelf favourites work in view only again: tap the star any time, without your 3 words.'],
  ['1.64.3', '28/dec/2026', 'New look for the watched tick on the Trophy Shelf: a raised green tick, without the circle.'],
  ['1.64.2', '28/dec/2026', 'Adding a Trophy Shelf list to your favourites, or taking it off, now needs editing on too. In view only, your favourites still show their star.'],
  ['1.64.1', '28/dec/2026', 'On the Trophy Shelf, adding and removing videos or years and searching for new lists now show only while editing is allowed.'],
  ['1.64.0', '28/dec/2026', 'Trophy Shelf: add any YouTube video by its link (its year is worked out for you), or remove one with the X on it and put it back later. Export everything and Restore now include the Trophy Shelf: lists, favourites, watched ticks and removed videos.'],
  ['1.63.0', '28/dec/2026', 'The Trophy Shelf is now a view inside Hidden Shelf, next to the carousel, wall and spines: same header, filters and search. New Not watched filter, and the page numbers are above the videos.'],
  ['1.62.5', '28/dec/2026', 'Trophy Shelf: lists are split into pages. Use the page numbers or Next page, instead of an ever longer list.'],
  ['1.62.4', '28/dec/2026', 'Trophy Shelf: a small tick appears on videos you have watched, by itself when 20 seconds or less are left. You can also mark one as watched, or undo it.'],
  ['1.62.3', '28/dec/2026', 'Trophy Shelf videos open like a game page: the card flies out of its tile, turns over and rattles as it lands, and closes with a sweep of light. Follows the Cinematic effects switch.'],
  ['1.62.2', '28/dec/2026', 'The Trophy Shelf now has the same look and colours as the rest of Hidden Shelf.'],
  ['1.62.1', '28/dec/2026', 'Trophy Shelf: shows one year at a time, chosen from a Year list and remembered, and a Home button takes you back to your shelf.'],
  ['1.62.0', '28/dec/2026', 'New: the Trophy Shelf (the cup at the top, or T). Top 10s, rankings and best-of lists from your YouTube channels, a shelf per year, with topics, favourites and Find year. Needs the helper.'],
  ['1.61.5', '28/dec/2026', 'The copy stamp is a little smaller.'],
  ['1.61.4', '28/dec/2026', 'The copy stamp is tilted a little more, like a stamp pressed by hand.'],
  ['1.61.3', '28/dec/2026', 'The copy stamp now sits just inside the cover’s bottom-left corner instead of hanging over its edge.'],
  ['1.61.2', '28/dec/2026', 'The copy stamp moved to the bottom-left corner of the cover, and Bootleg and Print & play are easier to read on dark box art.'],
  ['1.61.1', '28/dec/2026', 'The gold Genuine stamp stands out better on bright covers: a thin dark outline and raised, embossed edges.'],
  ['1.61.0', '28/dec/2026', 'Genuine games now get a shiny gold-foil stamp on the cover, with a glint of light sweeping across it now and then.'],
  ['1.60.5', '28/dec/2026', 'The copy stamp on the cover is a little smaller.'],
  ['1.60.4', '28/dec/2026', 'The gaps in the copy stamp’s word are now tiny, so Genuine, Bootleg and Print & play read clearly.'],
  ['1.60.3', '28/dec/2026', 'The word on the copy stamp has a few small gaps in its ink too, still easy to read.'],
  ['1.60.2', '28/dec/2026', 'The copy stamp now looks hand-pressed: patches of its ring and rim have no ink, while Genuine, Bootleg or Print & play stays readable.'],
  ['1.60.1', '28/dec/2026', 'The Genuine / Bootleg / Print & play stamp moved to the top-right corner of the game’s cover, a little bigger and clearer.'],
  ['1.60.0', '28/dec/2026', 'Edit lock: turning editing on now asks for 3 words, picked in any order from a grid of 25. You choose them the first time you turn editing on, and can change them in About. Needs the helper; every device uses the same words.'],
  ['1.59.1', '28/dec/2026', 'New Copy filter in More filters: show only your Genuine, Bootleg or Print & play games, or bootlegs and print & play together, in every view.'],
  ['1.59.0', '28/dec/2026', 'A small, faint rubber stamp over the first word of each game’s title shows whether your copy is Genuine, a Bootleg or Print & play. It is Genuine unless you change it while editing the game.'],
  ['1.58.4', '27/dec/2026', 'YouTube videos show their length on the thumbnail, like “12 min” or “1 hr 30 min”.'],
  ['1.58.3', '27/dec/2026', 'A game can now get up to 30 YouTube videos found for it (was 15), plus one from any channel it has nothing from yet.'],
  ['1.58.2', '27/dec/2026', 'The solo banner no longer drops in: it appears in its place on the cover, knocks it, and its cloth unrolls with a flap.'],
  ['1.58.1', '27/dec/2026', 'The solo banner now makes an entrance: after the rating star lands it drops onto the cover, knocks it, and its cloth unrolls with a flap.'],
  ['1.58.0', '27/dec/2026', 'Export everything now includes your YouTube channel list, and a restore adds back any channels that are missing.'],
  ['1.57.9', '27/dec/2026', 'Solo banner: “via app” when the official solo needs the publisher’s app (like Clank! Catacombs). The Playable solo picker now lets you choose official, official via app, or fan-made.'],
  ['1.57.8', '27/dec/2026', 'The solo war banner moved to the bottom-right corner of the game’s cover, taller, with a crossbar and spearhead, so it stands out on every game.'],
  ['1.57.7', '27/dec/2026', 'The solo banner on a game’s page has a brighter, modern look and clearer names: “Official solo” in green, “Fan-made solo” in purple.'],
  ['1.57.6', '27/dec/2026', 'Games that officially need 2 or more players and are solo only through a fan-made variant, like For Sale, now show the “Fan-made solo” banner.'],
  ['1.57.5', '27/dec/2026', 'On a game’s page, playable solo games now fly a “Solo” war banner by their title, or a “Fan-made solo” one when you marked a game solo that officially needs more players.'],
  ['1.57.4', '27/dec/2026', 'Set Playable solo yourself on a game’s page while editing, for example for a fan-made solo variant. It can also turn solo off, or follow BoardGameGeek again.'],
  ['1.57.3', '27/dec/2026', 'Games you add are marked Playable solo when BoardGameGeek lists them for 1 player, so they show up in the Playable solo filter.'],
  ['1.57.2', '26/dec/2026', 'Backup and sync now says that Export everything includes your game files, and that RESET leaves them alone.'],
  ['1.57.1', '26/dec/2026', 'How to play tab: My files now comes below Learn to play.'],
  ['1.57.0', '26/dec/2026', 'My files on a game’s How to play tab: upload rulebooks, player aids, variants and campaigns (PDF or images). They are kept in the helper’s folder for every device, and Export everything now includes them.'],
  ['1.56.0', '24/dec/2026', 'New YouTube channels tab in the menu: see the channels videos are picked from, and add or remove them without editing channels.json.'],
  ['1.55.7', '10/dec/2026', 'The sample shelf has 23 games now: three more Owned games sit on the cull list, each with its reason.'],
  ['1.55.6', '10/dec/2026', 'The sample shelf now has 20 games: ten Owned, plus 3 Sold, 3 Given away and 4 on the Wishlist, so every tab has something to see.'],
  ['1.55.5', '6/dec/2026', 'What should we play?: says “today” during the day and “tonight” from 5 pm: Today you play, Not today, and so on.'],
  ['1.55.4', '6/dec/2026', 'What should we play?: only tonight’s game spins, its own box cover blurred until it slows down. Quicker to start, however many games you have.'],
  ['1.55.3', '6/dec/2026', 'What should we play?: the box keeps turning at an even pace right up to the landing, without the long slow crawl or the glowing oval behind it.'],
];
let settingsTab = 'backup';
function paintSettingsTabs(tab) {
  const bar = $('#settingsTabs');
  bar.replaceChildren(...SETTINGS_TABS.map(([id, label]) => el('button', {
    type: 'button', role: 'tab', id: `stab-${id}`, text: label, 'aria-selected': String(id === tab), tabindex: id === tab ? '0' : '-1',
    onclick: () => { settingsTab = id; renderSettings(true); $('#settingsBody').scrollTop = 0; },
  })));
  bar.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('#settingsBody').setAttribute('aria-labelledby', `stab-${tab}`);
}
$('#settingsTabs').addEventListener('keydown', (e) => {
  const to = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!to) return;
  e.preventDefault();
  const i = SETTINGS_TABS.findIndex(([id]) => id === settingsTab);
  settingsTab = SETTINGS_TABS[(i + to + SETTINGS_TABS.length) % SETTINGS_TABS.length][0];
  renderSettings(true).then(() => $(`#stab-${settingsTab}`)?.focus());
});
async function openSettings(tab = 'backup') {
  settingsTab = tab;
  await renderSettings(true);
  if (!$('#settings').open) $('#settings').showModal();
}

async function renderSettings(animate = false) {
  const body = $('#settingsBody');
  const last = await store.get('meta', 'lastExport');
  const savedAt = await store.lastSaved();
  const cov = images.coverage('cover', S.games), gal = images.coverage('gallery', S.games);
  const pc = await store.get('meta', 'pack:cover'), pg = await store.get('meta', 'pack:gallery');
  const est = await store.estimate();
  const mediaSum = media.summary();
  const fileIn = el('input', { type: 'file', accept: '.zip,.json,application/zip,application/json', hidden: true });
  fileIn.addEventListener('change', async () => {
    const files = [...fileIn.files]; fileIn.value = '';
    if (files.length) askImport(files);
  });
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message || 'That did not work.'); console.warn(e); } finally { btn.disabled = false; } };
  const zipBtn = el('button', { class: 'btn accent', type: 'button', text: 'Export everything (.zip)' });
  zipBtn.onclick = () => busy(zipBtn, async () => { banner('Packing…', 0.1); const how = await io.exportAll((p) => banner('Packing…', p)); banner(null); if (how !== 'cancelled') toast('Backup ready'); updateMenuDot(); renderSettingsSoon(); });
  const importBtn = isSimple() ? null : el('button', { class: 'btn ghost', type: 'button', text: 'Restore…', onclick: () => fileIn.click() });
  // Send to client and its other half, Get my shelf from the server (on a client using the server's address).
  // Not shown when the shelf is synced with the server: every client then has it already.
  const sendBtn = canSend && !syncOn && S.games.length ? el('button', { class: 'btn ghost', type: 'button', text: 'Send to client…', onclick: () => openSendToClient() }) : null;
  const getBtn = lookupOn && !syncOn && !onServer() && !isSimple() ? el('button', { class: 'btn ghost', type: 'button', text: 'Get my shelf from the server', onclick: () => { $('#settings').close(); getShelfFromServer(); } }) : null;
  const sy = sync.summary();
  const syncNowBtn = syncOn ? el('button', { class: 'btn ghost', type: 'button', text: 'Sync now', onclick: () => busy(syncNowBtn, async () => { const r = await sync.syncNow(); toast(r.ok ? 'In step with the server' : `Could not sync: ${r.message}`, 5000); renderSettingsSoon(); }) }) : null;
  const syncSec = syncOn ? el('section', { class: 'sec' },
    el('h3', { text: 'Server' }),
    el('p', { text: `This shelf is kept on the server (${location.host}). Every change you make here is saved there within a few seconds, and your other clients pick it up when they are opened or every 30 seconds while they are on screen. Where two clients changed the same game, the newest change wins.` }),
    el('p', { style: 'margin-top:10px', class: sy.ok ? '' : 'bad', text: sy.ok ? (sy.at ? `Last in step with the server: ${fmtDateTime(sy.at)}.${sy.waiting.length ? ` Waiting to be sent: ${sy.waiting.join(', ')}.` : ''}` : 'Not synced yet.') : `The last sync did not work: ${sy.message} Your changes stay on this device and go up when the server is back.` }),
    el('div', { class: 'btns' }, syncNowBtn)) : null;
  const simple = isSimple();
  const appBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Top Shelf export…', onclick: exportForApp });

  const folderBits = [];
  if (simple) {
    folderBits.push(el('p', { text: io.folderState === 'linked' ? `Linked to the folder "${io.folderName()}". Changes are saved there automatically.` : 'Linking a folder is part of editing. Allow editing (the lock at the top) to change it.' }));
  } else if (io.folderSupported) {
    const st = io.folderState;
    if (st === 'linked') {
      folderBits.push(el('p', { text: `Linked to the folder "${io.folderName()}". Status changes are saved there automatically as shelf-statuses.json.` }),
        el('div', { class: 'btns' }, el('button', { class: 'btn ghost', type: 'button', text: 'Stop linking', onclick: async () => { await io.unlinkFolder(); renderSettings(); } })));
    } else if (st === 'needs-permission') {
      folderBits.push(el('p', { text: `Folder "${io.folderName()}" needs your permission again this session.` }),
        el('div', { class: 'btns' }, el('button', { class: 'btn accent', type: 'button', text: 'Allow access', onclick: async () => { await io.reconnectFolder(); renderTabs(); applyFilter(); renderSettings(); } }),
          el('button', { class: 'btn ghost', type: 'button', text: 'Stop linking', onclick: async () => { await io.unlinkFolder(); renderSettings(); } })));
    } else {
      folderBits.push(el('p', { text: 'On a computer with Chrome or Edge you can link a folder, and every change is saved into it as a file you control.' }),
        el('div', { class: 'btns' }, el('button', { class: 'btn ghost', type: 'button', text: 'Link a folder…', onclick: async () => { try { await io.linkFolder(); renderTabs(); applyFilter(); renderSettings(); } catch (e) { if (e.name !== 'AbortError') toast('Could not link that folder.'); } } })));
    }
  } else {
    folderBits.push(el('p', { text: 'Linking a folder is only available in Chrome or Edge on a computer. On this device, use export and restore.' }));
  }

  const kv = (rows) => el('dl', { class: 'kv' }, rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]));
  const dataCmp = (pk) => (pk && pk.data_version !== S.header.data_version ? ` (built for ${pk.data_version})` : '');
  const stale = last ? (Date.now() - new Date(last)) / 864e5 : null;

  // the button answers on the spot, and the answer stays under it
  const updNote = el('p', { class: 'act-note', role: 'status', 'aria-live': 'polite', text: notes.update });
  const updBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Check for an app update' });
  updBtn.onclick = () => busy(updBtn, async () => {
    notes.update = updNote.textContent = 'Checking…';
    const r = await checkUpdate();
    notes.update = r.text; updNote.textContent = r.text;
    if (r.ready) updNote.append(' ', el('button', { class: 'btn accent small', type: 'button', text: 'Update now', onclick: r.ready }));
  });
  const backupTab = [
    syncSec,
    el('section', { class: 'sec' },
      el('h3', { text: 'Backup and sync' }),
      el('p', { text: `Your status changes, photos and videos live in this browser (${status.size()} status changes, ${mediaSum.photos} photos, ${mediaSum.videos} videos so far). Export everything into one zip file to keep a backup or to move it to your other device.${lookupOn ? ' The zip also includes the game files (rulebooks, player aids, variants and campaigns), the YouTube channel list and the Trophy Shelf (lists, favourites, watched ticks) kept by the helper, so it can be large. Those files are not copied between devices: every device opens them from the helper.' : ''} ${simple ? 'To bring a backup back, allow editing first (the lock at the top).' : 'To bring it back, choose that zip with Restore; you will be asked whether to merge or replace.'}` }),
      el('div', { class: 'btns' }, zipBtn, importBtn, sendBtn, getBtn),
      sendBtn ? el('p', { style: 'margin-top:10px', text: 'Send to client puts this shelf on another device on the same Wi-Fi (a phone, a tablet, another computer): a QR code opens it there. On a PC the server is the helper started with start-lan.bat.' }) : null,
      getBtn ? el('p', { style: 'margin-top:10px', text: 'Get my shelf from the server fetches what another device sent with Send to client, and asks whether to merge or replace.' }) : null,
      el('p', { style: 'margin-top:12px', text: savedAt ? `Last saved on this device: ${fmtDateTime(savedAt)}. Changes are saved here by themselves.` : 'Nothing saved on this device yet. Changes are saved here by themselves.' }),
      el('p', { style: 'margin-top:0', text: last ? `Last export: ${fmtDate(last)}${stale > 30 ? '. It has been a while, so consider exporting again.' : '.'}` : status.size() ? 'You have not exported yet. If this browser clears its data, these changes would be lost.' : 'Nothing to export yet.' }),
      fileIn),
    el('section', { class: 'sec' }, el('h3', { text: 'Desktop folder' }), ...folderBits),
    el('section', { class: 'sec' },
      el('h3', { text: 'Images on this device' }),
      kv([['Covers', `${cov.have} of ${cov.want}${dataCmp(pc)}`], ['Photos', `${gal.have} of ${gal.want}${dataCmp(pg)}`], ['Storage used', est?.usage ? fmtBytes(est.usage) : 'Unknown']]),
      ...(!simple && (cov.have < cov.want || gal.have < gal.want)
        ? [el('p', { style: 'margin-top:10px', text: 'Some game images are not on this device. Restore a backup zip that has them (Export everything includes them all).' })]
        : [el('p', { style: 'margin-top:10px', text: 'All game covers and photos are stored on this device. They are included in your export, so there is nothing more to do.' })]),
      el('p', { style: 'margin-top:10px', text: store.persistent ? 'Your shelf is saved in this browser. Browsers can clear stored data when space runs low, most often Safari on iPhone, and adding this app to your home screen helps. A backup (Export everything) is what keeps it safe.' : 'This browser blocked local storage, so changes will be lost when you close the page.' }),
      ),
    el('section', { class: 'sec' },
      el('h3', { text: 'Top Shelf export' }),
      el('p', { text: 'Need your games in another app? Pick the app, name the topic, choose and rank the games, and get a zip of cover images.' }),
      el('div', { class: 'btns' }, appBtn)),
    el('section', { class: 'sec' },
      el('h3', { text: 'Reset Hidden Shelf' }),
      el('p', { text: simple
        ? 'This erases everything on this device after making a backup. To use it, allow editing first (the lock at the top).'
        : 'Start again from nothing. It first makes the same backup zip as "Export everything", and only after that has finished and you type RESET does it erase every record, photo, video, cover and setting on this device. Game files kept by the helper are not touched.' }),
      ...(simple ? [] : [el('div', { class: 'btns' }, el('button', { class: 'btn ghost danger-outline', type: 'button', text: 'RESET Everything',
        onclick: () => openReset({ summary: { statuses: status.size(), photos: mediaSum.photos, videos: mediaSum.videos, covers: mediaSum.covers || 0 } }) }))])),
  ];
  const aboutTab = [
    el('section', { class: 'sec' },
      el('h3', { text: 'About' }),
      kv([
        ['Mode', simple ? 'View only' : 'Editing allowed'],
        ['Lookup helper', lookupOn ? 'Running (adding games is on)' : 'Not running (adding games is off)'],
        ['App version', `${APP_VERSION} (${APP_BUILD_DATE})`],
        ['File format', SCHEMA_VERSION],
        ['Game data', `${S.header.data_version} (format ${S.header.schema_version})`],
        ['Games', String(S.games.length)],
        ['Status changes', String(status.size())],
        ['Your photos and videos', `${mediaSum.photos} photos, ${mediaSum.videos} videos, ${mediaSum.hidden} hidden`],
      ]),
      el('p', { style: 'margin-top:12px', text: simple ? 'The shelf is view only, so nothing can be changed by accident. Tap the lock at the top to allow editing.' : 'Tip: press and hold a game (or right-click it) for quick actions: open it, change its status, or mark it Cull.' }),
      el('div', { class: 'btns', style: 'margin-top:10px' }, updBtn),
      updNote),
    lookupOn ? el('section', { class: 'sec' },                    // the edit lock (1.60.0)
      el('h3', { text: 'Edit lock' }),
      el('p', { text: lockSet ? 'Turning editing on needs your 3 words, on every device. Change them here; other devices will then need the new words.' : 'Editing has no lock yet. The first time you turn editing on, you choose 3 words that are then needed to edit.' }),
      lockSet ? el('div', { class: 'btns', style: 'margin-top:10px' }, el('button', { class: 'btn ghost', type: 'button', text: 'Change my 3 words', onclick: async () => { $('#settings').close(); await editlock.changeWords(); } })) : null) : null,
    el('section', { class: 'sec credit' },
      el('h3', { text: 'Made by' }),
      el('div', { class: 'bgg-row', style: 'margin-bottom:10px' }, el('small', { class: 'quiet-note', text: 'Game information comes from BoardGameGeek.' })),
      el('p', {}, 'Designed by dbkungfu: ', el('a', { href: 'https://boardgamegeek.com/profile/dbkungfu', target: '_blank', rel: 'noopener noreferrer', text: 'boardgamegeek.com/profile/dbkungfu' })),
      el('p', {}, 'Check out more board game projects on my GitHub: ', el('a', { href: 'https://github.com/dbkungfu/', target: '_blank', rel: 'noopener noreferrer', text: 'github.com/dbkungfu' }))),
    el('section', { class: 'sec legal' },
      el('h3', { text: 'Copyright and free use' }),
      el('p', { class: 'copyline', text: `Hidden Shelf © 2026 dbkungfu` }),
      el('p', {}, 'Free to use for yourself, your family and friends, a hobby, study or research. You may change it for your own use and share it, as long as it stays non-commercial and you keep the license with it.'),
      el('p', {}, 'You may not sell it, sell a copy or something built from it, include it in a paid product or service, or use it to make money. If you want to use it commercially, ask first.'),
      el('p', {}, 'It uses the ', el('a', { href: 'https://polyformproject.org/licenses/noncommercial/1.0.0/', target: '_blank', rel: 'noopener noreferrer', text: 'PolyForm Noncommercial License 1.0.0' }), '. The full text is in the ', el('a', { href: 'LICENSE.md', target: '_blank', rel: 'noopener noreferrer', text: 'LICENSE.md' }), ' file that comes with the app. Made by ', el('a', { href: 'https://github.com/dbkungfu', target: '_blank', rel: 'noopener noreferrer', text: 'dbkungfu' }), ' (', el('a', { href: 'https://boardgamegeek.com/profile/dbkungfu', target: '_blank', rel: 'noopener noreferrer', text: 'BoardGameGeek' }), ').'),
      el('p', {}, 'Game names, box covers and descriptions belong to their publishers and owners, and are not covered by this license. They come from sources such as BoardGameGeek and YouTube, and are shown only so your shelf can display your own collection. Hidden Shelf is an independent hobby project, not affiliated with BoardGameGeek, YouTube, GitHub or Netlify.'),
      el('p', {}, 'Fonts: Fraunces, Nunito and Caveat, under the SIL Open Font License.')),
  ];
  const tab = SETTINGS_TABS.some(([id]) => id === settingsTab) ? settingsTab : 'backup';
  paintSettingsTabs(tab);
  if (tab === 'backup') body.replaceChildren(...backupTab);
  else if (tab === 'about') body.replaceChildren(...aboutTab.filter(Boolean));
  else if (tab === 'channels') renderChannels(body, { helper: lookupOn, simple: isSimple() });
  else if (tab === 'updates') body.replaceChildren(el('section', { class: 'sec' }, el('h3', { text: 'Update' }),
    ...UPDATES.slice(0, UPDATES_MAX).map(([ver, date, text]) => el('div', { class: 'upd-item' }, el('p', { class: 'upd-head', text: `v${ver}\u00a0\u00a0${date}` }), el('p', { text })))));
  else if (tab === 'glance') renderStats(body, S.games, statsApi, animate);
  else if (tab === 'howto') renderHowTo(body, { helper: lookupOn, onDone: () => $('#settings').close() });
  else renderKeys(body);
}
// Import: read the file first, say what is inside, then let the person choose merge or replace.
async function askImport(files) {
  const dlg = $('#importAsk'), body = $('#importAskBody');
  const close = () => dlg.close();
  const done = () => el('div', { class: 'btns' }, el('button', { class: 'btn accent', type: 'button', text: 'Done', onclick: close }));
  body.replaceChildren(el('p', { class: 'muted', text: 'Reading the file…' }));
  if (!dlg.open) dlg.showModal();
  let read;
  try { read = await io.readImport(files); } catch (e) { read = { items: [], problems: [{ name: files[0]?.name || 'file', message: e.message || 'Could not read this file.' }], sum: {} }; }
  const probs = read.problems.map((p) => el('div', { class: 'bad', text: `${p.name}: ${p.message}` }));
  if (!read.items.length) {
    body.replaceChildren(el('p', { text: 'Nothing in this file can be restored.' }), el('div', { class: 'report' }, ...probs), done());
    return;
  }
  const bits = io.describeImport(read.sum);
  const hasUser = read.items.some((i) => i.data.file_type === 'statuses' || i.data.file_type === 'media');
  const mine = [`${status.size()} status changes`, `${media.summary().photos} photos`, `${media.summary().videos} videos`].join(', ');
  const run = async (mode) => {
    body.replaceChildren(el('p', { class: 'muted', text: 'Restoring…' }));
    let out;
    try { out = await io.applyImport(read, mode, (p) => banner('Restoring images…', p)); } catch (e) { out = [{ name: 'Restore', ok: false, message: e.message || 'That did not work.' }]; }
    banner(null);
    const newLibrary = read.items.some((i) => i.data.file_type === 'library') && out.some((r) => r.ok && /library/.test(r.name));
    if (newLibrary) dlg.addEventListener('close', () => location.reload(), { once: true });      // the new games load on the next start
    cf.reloadImages(); renderTabs(); applyFilter(); updateMenuDot(); renderSettingsSoon();
    const ok = out.filter((r) => r.ok).length;
    body.replaceChildren(
      el('p', { text: ok ? (mode === 'replace' ? 'Everything was replaced with what is in the file.' : 'Merged. Where both had a change, the newest one was kept.') : 'Nothing was restored.' }),
      el('div', { class: 'report' }, ...out.map((r) => el('div', { class: r.ok ? '' : 'bad', text: `${r.name.replace(/^.*\//, '')}: ${r.message}` }))),
      done());
    if (ok) toast(mode === 'replace' ? 'Replaced' : 'Merged');
  };
  const choice = (title, text, mode, cls = '') => el('button', { class: `ichoice ${cls}`, type: 'button', onclick: () => run(mode) }, el('b', { text: title }), el('span', { text }));
  // records for games this device does not have, and no game list in the file to put them on: a backup from before backups held the games
  const hasLibrary = read.items.some((i) => i.data.file_type === 'library');
  const inFile = new Set(read.items.filter((i) => i.data.file_type === 'library').flatMap((i) => (i.data.index?.games || []).map((g) => g.id)));
  const orphans = hasLibrary ? 0 : read.items.filter((i) => i.data.file_type === 'statuses')
    .reduce((n, i) => n + Object.keys(i.data.statuses || {}).filter((id) => !id.startsWith('wish:') && !S.byId.has(id) && !inFile.has(id)).length, 0);
  body.replaceChildren(
    el('p', { text: `This file contains ${bits.length ? bits.join(', ') : 'no game data'}.` }),
    ...(orphans ? [el('p', { class: 'bad', role: 'alert', text: `Heads up: ${orphans} of its records are for games that are not on this device, and this file has no game list (it was made before backups included the games). Those games will not show up until you also restore a zip that has them, such as one made with "Export everything" in this version.` })] : []),
    ...(probs.length ? [el('div', { class: 'report' }, ...probs)] : []),
    ...(hasUser ? [
      choice('Merge', 'Keep both. Where the same game or photo has a change in each place, the newest change wins. Safe: nothing you did later is lost.', 'merge', 'rec'),
      choice('Replace everything', `Remove what is on this device (${mine}) and use only what is in the file.`, 'replace', 'warn'),
    ] : read.items.some((i) => i.data.file_type === 'library')
      ? [choice('Restore games', 'Add these games, with their details and box art, to this device.', 'merge', 'rec')]
      : [choice('Restore images', 'Add these images to this device.', 'merge', 'rec')]),
    el('div', { class: 'btns' }, el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: close })),
  );
}

// ---- Simple (view only) or Advanced -------------------------------------------------------
function paintMode() {
  const simple = isSimple();
  const b = $('#modeBtn');
  $('#modeUse').setAttribute('href', simple ? '#i-lock' : '#i-unlock');
  $('#modeLab').textContent = simple ? 'View only' : 'Editing';
  b.setAttribute('aria-pressed', String(!simple));
  b.setAttribute('aria-label', simple ? 'View only. Tap to allow editing' : 'Editing is on. Tap to go back to view only');
  b.setAttribute('data-tip', simple ? 'View only' : 'Editing');
}
function askEdit() {
  const dlg = $('#modeAsk');
  dlg.querySelector('#modeAskBody').replaceChildren(el('div', { class: 'mode-ask' },
    el('p', { text: 'The shelf is view only right now, so a stray tap cannot change anything.' }),
    el('p', { text: 'Editing lets you:' }),
    el('ul', {}, ['change a game’s status, notes and plays', 'put games on the cull list', 'add photos and videos, and change covers', lookupOn ? 'add games from BoardGameGeek, and restore a backup' : 'restore a backup'].map((t) => el('li', { text: t }))),
    el('div', { class: 'btns' },
      el('button', { class: 'btn accent', type: 'button', text: 'Allow editing', onclick: () => { dlg.close(); setMode('advanced'); toast('Editing is on. Tap the lock to go back to view only.', 3500); } }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Stay view only', onclick: () => dlg.close() }))));
  dlg.showModal();
}
$('#modeBtn').addEventListener('click', async () => {
  if (isSimple()) {
    const ok = lookupOn ? await editlock.requestEdit() : null;      // the edit lock (1.60.0): 3 words, kept by the helper
    if (ok === null) askEdit();                                       // no helper, so no lock: ask as before
    else if (ok) { lockSet = true; setMode('advanced'); toast('Editing is on. Tap the lock at the top to lock it again.', 3500); }
  } else {
    setMode('simple');
    editlock.lockEdit();
    toast(lockSet ? 'Editing is locked. Your 3 words open it again.' : 'View only. Nothing can be changed by accident.', 3500);
  }
});
/** The empty-shelf buttons (sample, restore, get from server) turn editing on by themselves; with a lock set they ask for the words. */
async function editForEmpty() {
  if (!isSimple()) return true;
  if (lookupOn && lockSet) { const ok = await editlock.requestEdit(); if (!ok) return false; }      // false: closed; null: the helper went away
  setMode('advanced');
  return true;
}
/** For the Trophy Shelf (1.62.0): make sure editing is on, asking for the 3 words if needed. */
async function allowEdit() {
  if (!isSimple()) return true;
  const ok = await editlock.requestEdit();
  if (!ok) return false;
  lockSet = true; setMode('advanced');
  return true;
}
let gameSearch = '';                                              // what was typed for the games, while the search box looks for lists
/** The Trophy Shelf opened or closed: which button is lit, and what the search box is for. */
function topsChanged() {
  const on = tops.isOpen();
  closePop(); closeSortMenu();
  if (on) gameSearch = searchInput.value;
  searchInput.value = on ? '' : gameSearch;
  searchBox.classList.toggle('open', !!searchInput.value);
  searchInput.placeholder = on ? 'Find a list' : 'Find a game';
  searchInput.setAttribute('aria-label', searchInput.placeholder);
  paintView(); renderTabs();
}
const showTops = () => { if (tops.isOpen()) tops.closeTops(); else if (lookupOn) tops.openTops({ allowEdit, openPop, chevron: sortChevron, onChange: topsChanged }); else toast('The Trophy Shelf needs the helper (start.bat, run.bat or your home server).'); };
for (const c of $$('.cupbtn')) c.addEventListener('click', showTops);
window.addEventListener('shelf:locked', () => {                    // the helper turned down a change: this device has no good pass
  if (!isSimple()) setMode('simple');
  toast('Editing is locked. Tap the lock at the top and enter your 3 words, then try again.', 7000);
});
onMode(() => {
  paintMode();
  if (S.sel.size) { S.sel.clear(); syncSelection(); }
  renderBulk();
  renderChips();
  if ($('#settings').open) renderSettings();
});
paintMode();

const renderSettingsSoon = debounce(() => { if ($('#settings').open) renderSettings(); }, 50);
$('#menuBtn').addEventListener('click', () => openSettings('backup'));

async function updateMenuDot() {
  const last = await store.get('meta', 'lastExport');
  const old = !last || (Date.now() - new Date(last)) / 864e5 > 30;
  $('#menuDot').hidden = !((status.size() > 0 || media.summary().total > 0) && old);
}

// ---------------------------------------------------------------------------
// service worker + update banner
// ---------------------------------------------------------------------------
let swReg = null;
const notes = { update: '' };
$('#settings').addEventListener('close', () => { notes.update = ''; });
/** Looks for a newer version and says what it found. `ready` is set when one is waiting to be switched on. */
async function checkUpdate() {
  if (!swReg) return { text: 'This copy is not installed from a web address, so there are no updates to check. A copy run from start.bat is updated by replacing its files.' };
  try { await swReg.update(); } catch { return { text: 'Could not reach the server to check. Are you online?' }; }
  await new Promise((r) => setTimeout(r, 1500));
  if (swReg.waiting) return { text: 'A new version is ready.', ready: () => swReg.waiting?.postMessage('skip') };
  if (swReg.installing) return { text: 'A new version is being downloaded. Check again in a moment.' };
  return { text: `You are on the latest version (${APP_VERSION}).` };
}
function offerUpdate(reg) {
  banner('A new version is ready.', null, { label: 'Update now', fn: () => reg.waiting?.postMessage('skip') });
}
async function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  try {
    const hadController = !!navigator.serviceWorker.controller;      // a first visit has nobody to replace, so it must not reload itself when the worker takes over
    swReg = await navigator.serviceWorker.register('sw.js');
    if (swReg.waiting && navigator.serviceWorker.controller) offerUpdate(swReg);
    swReg.addEventListener('updatefound', () => {
      const w = swReg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(swReg); });
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  } catch (e) { console.warn('service worker', e); }
}

// ---------------------------------------------------------------------------
// keyboard
// ---------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  const typing = t.matches?.('input, select, textarea');
  if (e.key === '/' && !typing && !detail.isOpen() && !document.querySelector('dialog[open]')) { e.preventDefault(); openSearch(true); return; }
  if (typing || detail.isOpen() || document.querySelector('dialog[open]')) return;
  if (e.key === '?') { e.preventDefault(); showKeys(); return; }
  if (e.key === 'v' || e.key === 'V') { e.preventDefault(); setView(VIEWS[(VIEWS.indexOf(S.view) + 1) % VIEWS.length]); return; }
  if (e.key === 't' || e.key === 'T') { e.preventDefault(); showTops(); return; }
  if (e.key === 's' || e.key === 'S') { e.preventDefault(); showStats(); return; }
  if (e.key === 'm' || e.key === 'M') { e.preventDefault(); toggleSound(); return; }
  if ((e.key === 'f' || e.key === 'F') && fullscreen.supported()) { e.preventDefault(); fullscreen.toggle(); return; }
  if (e.key === 'p' || e.key === 'P') { e.preventDefault(); $('#pickBtn').click(); return; }
  if (/^[1-5]$/.test(e.key)) { e.preventDefault(); $(`#tabs button[data-tab="${['owned', 'sold', 'given_away', 'wish', 'all'][Number(e.key) - 1]}"]`)?.click(); return; }
  if (tops.isOpen()) {                             // the Trophy Shelf: Left and Right turn the page, Escape goes back to the games
    if (e.key === 'Escape') { e.preventDefault(); tops.closeTops(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); tops.stepTops(e.key === 'ArrowLeft' ? -1 : 1); }
    return;
  }
  if (S.view === 'spines' && !t.closest?.('a, select')) {         // the shelves: Left and Right go to the next shelf
    const to = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (to) { e.preventDefault(); spines.stepPage(to); return; }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); spines.goPage(e.key === 'Home' ? 0 : spines.pageCount() - 1); return; }
  }
  if (S.view !== 'carousel') {                     // on the wall and the shelf the arrow keys scroll, Escape clears a selection
    if (e.key === 'Escape' && S.sel.size) { S.sel.clear(); syncSelection(); }
    return;
  }
  if (t.closest?.('.track')) return;
  const move = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[e.key];
  if (move) { e.preventDefault(); Math.abs(move) === 1 ? cf.stepWrap(move) : cf.step(move); }
  else if (e.key === 'Home') { e.preventDefault(); cf.goTo(0); }
  else if (e.key === 'End') { e.preventDefault(); cf.goTo(S.list.length - 1); }
  else if ((e.key === 'Enter' || e.key === ' ') && !t.closest?.('button, a, select')) { e.preventDefault(); openCurrent(); }
});
// ---- auto rotation (autoplay.js): after 10 s without a touch the carousel moves on by itself; toggle in its corner ----
function paintAuto() {
  const on = autoplay.isOn(), b = $('#autoBtn');
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? 'Auto rotate is on. Tap to turn it off' : 'Auto rotate is off. Tap to turn it on');
  $('#autoLab').textContent = on ? 'Auto' : 'Auto off';
  b.hidden = S.list.length < 2;
}
$('#autoBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  autoplay.setOn(!autoplay.isOn());
  toast(autoplay.isOn() ? 'Auto rotate is on: the carousel turns by itself after 10 seconds without a touch' : 'Auto rotate is off', 3000);
});
$('#autoBtn').addEventListener('pointerdown', (e) => e.stopPropagation());   // not a drag on the carousel
$('#prevBtn').addEventListener('click', () => cf.stepWrap(-1));
$('#nextBtn').addEventListener('click', () => cf.stepWrap(1));

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
function fatal(msg) {
  const f = $('#fatal');
  f.hidden = false;
  f.replaceChildren(el('h1', { text: 'The shelf could not open', style: 'font:700 1.8rem var(--font-display);margin:0' }), el('p', { text: msg, style: 'color:var(--smoke);max-width:46ch' }),
    el('button', { class: 'btn', type: 'button', text: 'Try again', onclick: () => location.reload() }));
}

async function boot() {
  await store.ready();
  await library.init();                                    // the games come from this device (an import), from nothing (after a reset) or from the app's data folder
  const idx = await library.getIndex();
  const c = checkCompat(idx);
  if (!c.ok) throw new Error(c.message);
  S.header = idx; S.base = idx.games; S.games = idx.games; S.channels = idx.preferred_youtube_channels || [];
  S.byId = new Map(S.games.map((g) => [g.id, g]));
  io.setContext({ index: { games: S.base, header: S.header } });
  status.setDefault((id) => S.byId.get(id)?.st);     // the data file can mark a game as sold, given away or wish

  await Promise.all([images.init(), status.load(), media.init(), lookupAvailable()]);       // the helper decides whether "Add a game" is shown
  syncWishGames();
  applySolo();
  // Phones are view only by default (1.45.1): they never switch to editing by themselves, and phones that an empty
  // shelf switched before are put back to view only once. The empty-shelf buttons (sample, restore) still turn editing on.
  // The edit lock (1.60.0): a device left in editing without a good pass goes back to view only, so the words (or, the
  // first time, setting them) are asked when editing is turned on. An empty shelf with no lock has nothing to protect.
  const lock = lookupOn ? await editlock.lockInfo() : null;
  lockSet = !!lock?.set;
  if (lock && !lock.valid && !isSimple()) setMode('simple');
  else if (lock && !lock.set && !isSimple() && S.games.length) setMode('simple');
  if (fullscreen.isPhone()) {
    try { if (!localStorage.getItem('shelf.modeReset')) { localStorage.setItem('shelf.modeReset', '1'); setMode('simple'); } } catch { /* storage blocked */ }
  } else if (!S.games.length && isSimple() && !lockSet) setMode('advanced');     // computers: an empty shelf starts in editing mode, there is nothing to protect yet

  cf = new Coverflow({
    stage: $('#stage'), rail: $('#rail'),
    item: (i) => S.list[i],
    status: (i) => status.statusOf(S.list[i]?.id),
    cull: (i) => status.isCull(S.list[i]?.id),
    resolve: async (i) => {
      const g = S.list[i];
      const u = await images.getUrl('cover', g);
      if (u) return u;
      return S.packFailed || g.wishOnly ? g.coverUrl : null;
    },
    override: (g) => { const r = media.coverRec(g.id); return r ? { aspect: r.w / r.h, ph: r.ph, c1: r.c1, c2: r.c2 } : null; },
    onChange: onFocusChange,
    onOpen: () => openCurrent(),
  });
  autoplay.init({
    canRun: () => S.view === 'carousel' && !tops.isOpen() && S.list.length > 1 && !detail.isOpen() && !document.querySelector('dialog[open]') && !document.hidden
      && $('#welcome').hidden && !$('#stage').classList.contains('dragging') && !document.activeElement?.matches?.('input, textarea, select'),
    next: () => cf.stepWrap(1),
    paint: paintAuto,
  });

  wall = new Wall({
    host: $('#wall'),
    item: (i) => S.list[i],
    status: (i) => status.statusOf(S.list[i]?.id),
    cull: (i) => status.isCull(S.list[i]?.id),
    rating: (i) => status.ratingOf(S.list[i]?.id),
    selected: (i) => S.sel.has(S.list[i]?.id),
    meta: tileMeta,
    override: (g) => { const r = media.coverRec(g.id); return r ? { ph: r.ph } : null; },
    letters: letterFirsts,
    resolve: async (i) => {
      const g = S.list[i];
      const u = await images.getUrl('cover', g);
      if (u) return u;
      return S.packFailed || g.wishOnly ? g.coverUrl : null;
    },
    onOpen: openFromWall,
    onToggle: toggleSel,
  });
  spines = new Spines({
    host: $('#spines'),
    item: (i) => S.list[i],
    status: (i) => status.statusOf(S.list[i]?.id),
    cull: (i) => status.isCull(S.list[i]?.id),
    colors: (g) => { const r = media.coverRec(g.id); return [r?.c1 || g.c1, r?.c2 || g.c2]; },
    boxSize: (g) => { const own = status.boxOf(g.id); return own === 'random' ? '' : (own || g.box || ''); },
    resolve: async (i) => {
      const g = S.list[i];
      const u = await images.getUrl('cover', g);
      if (u) return u;
      return S.packFailed || g.wishOnly ? g.coverUrl : null;
    },
    onOpen: (i) => openFromWall(i, spines.els[i]),
  });
  initQuick({
    zones: [$('#stage'), $('#wall'), $('#spines')],
    blocked: () => isSimple() || detail.isOpen() || !!document.querySelector('dialog[open]') || $('#app').inert,      // the ring is all changes, so view only does not have it
    gameFrom: (e) => { const c = e.target.closest?.('.card, .tile, .spine'); return c ? S.list[Number(c.dataset.i)] || null : null; },
    cancel: () => cf.cancelPress(),
    actions: quickActions,
  });
  initPeek({
    zone: $('#wall'),
    blocked: () => detail.isOpen() || !!document.querySelector('dialog[open]') || !!document.querySelector('.qmenu') || S.sel.size > 0,
    gameFrom: (tile) => S.list[Number(tile.dataset.i)] || null,
    build: peekBuild,
  });
  paintView();
  $('#viewBtn').addEventListener('click', () => setView(VIEWS[(VIEWS.indexOf(S.view) + 1) % VIEWS.length]));
  for (const vb of $$('#viewSeg [data-view]')) vb.addEventListener('click', () => setView(vb.dataset.view));
  $('#spineEmptyReset').addEventListener('click', () => $('#emptyReset').click());
  $('#wallEmptyReset').addEventListener('click', () => $('#emptyReset').click());

  window.__shelf = { S, get cf() { return cf; }, get wall() { return wall; }, get spines() { return spines; } };   // handy for debugging in the console

  status.onChange(() => {
    if (syncWishGames()) S.dirty = true;
    if (applySolo()) S.dirty = true;
    // only the view on screen is refreshed: a hidden one is laid out again from the current list when you switch to it,
    // and refreshing it here could walk over games that are no longer in the list
    if (S.view === 'wall') wall.refresh(); else if (S.view === 'spines') spines.refresh();
    renderTabs();
    cf.refreshAllCards();
    const g = S.list[cf.index];
    if (g) updateInfo(g);
    S.dirty = true;
    if (!detail.isOpen()) applyFilter();
    io.writeFolderSoon();
    updateMenuDot();
  });

  media.onChange((game) => {
    cf.refreshGame(game);
    wall.rebind(game);
    const cur = S.list[cf.index];
    if (cur?.id === game) setGlow(cur);
    io.writeFolderMediaSoon(); updateMenuDot();
  });

  renderTabs();
  S.sort = SORT_FN[S.sort] ? S.sort : 'az';
  applyFilter(S.lastId);
  updateMenuDot();
  document.documentElement.dataset.ready = '1';
  const welcomeGet = (show) => {                                       // a client on the server's address can fetch what was sent: make that the main choice
    $('#welcomePC').hidden = !show;
    if (show) { $('#welcomePC').parentElement.prepend($('#welcomePC')); $('#welcomeSample').classList.replace('accent', 'ghost'); }
  };
  welcomeGet(lookupOn && !onServer());
  const hashGet = () => {                                              // opened from the QR code that Send to client shows
    if (location.hash !== '#get-shelf') return;
    history.replaceState(null, '', location.pathname + location.search);
    if (!syncOn) getShelfFromServer();
  };
  window.addEventListener('hashchange', hashGet);                      // the page was already open on the client
  // Server sync: when the server keeps the shelf (serve.py --server), pull what is newer, push what changed here.
  if (lookupOn) {
    const empty = !S.games.length;
    if (empty) $('#welcomeNote').textContent = 'Checking the server for your shelf…';
    const reloadOnce = () => {                                         // games or pictures arrived at start: show them (at most twice in a row)
      let n = 0; try { n = Number(sessionStorage.getItem('shelf.syncReloads') || 0); sessionStorage.setItem('shelf.syncReloads', String(n + 1)); } catch { /* none */ }
      if (n < 2) { reloading = true; location.reload(); }
    };
    let reloading = false;
    sync.start({
      reloadNeeded: (atStart) => { if (atStart) reloadOnce(); else banner('New games or pictures arrived from the server.', null, { label: 'Show them', fn: () => location.reload() }); },
      status: () => renderSettingsSoon(),
    }).then((ok) => {
      syncOn = ok;
      if (reloading) return;
      try { sessionStorage.removeItem('shelf.syncReloads'); } catch { /* none */ }
      if (ok) welcomeGet(false);
      if (empty && $('#welcomeNote').textContent.startsWith('Checking the server')) $('#welcomeNote').textContent = ok ? 'The server has no shelf yet. Load the sample or restore a backup here, and it is kept on the server.' : '';
      hashGet();
    });
  } else hashGet();
  try { if (sessionStorage.getItem(JUST_RESET)) { sessionStorage.removeItem(JUST_RESET); toast('Your shelf has been reset and is empty. Restore the backup zip to bring everything back.', 9000); } } catch { /* no session storage */ }

  io.initFolder().then(() => { renderTabs(); applyFilter(); }).catch(() => {});
  registerSW();
  store.requestPersistence();
}

boot().catch((e) => { console.error(e); fatal(e.message || String(e)); });
