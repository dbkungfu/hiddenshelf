// Game detail view: opens from the carousel, loads the full record lazily.
import { $, el, fill, ago, since, playersText, playersNum, playersNoun, fmtRange, ytId, todayISO, fmtDate, REDUCED, toast, fxOn } from './util.js';
import * as images from './images.js';
import * as status from './status.js';
import { askCullReason } from './cullreasons.js';
import { RATING_WORDS } from './ratings.js';
import * as media from './media.js';
import { icon as sprite, fact } from './icons.js';
import { stamp } from './stamp.js';
import { isSimple, onMode } from './mode.js';
import { sfx } from './sfx.js';
import * as library from './library.js';
import { confetti, lightSweep, unsweep } from './fx.js';
import { filesSection } from './gamefiles.js';
import { copyStamp, COPY_KINDS } from './copystamp.js';

let collectionP = null;
export function loadCollection() {
  if (!collectionP) {
    collectionP = library.getCollection()
      .then((c) => ({ header: c, byId: new Map(c.games.map((g) => [g.id, g])) }))
      .catch((e) => { collectionP = null; throw e; });
  }
  return collectionP;
}

const root = $('#detail');
const scroller = $('#detailScroll');
const app = $('#app');
let current = null;      // index item
let deps = null;
let open = false;
let token = 0;
let currentFull = null;   // full record of the open game

const WEIGHT_WORDS = [[1.6, 'Light'], [2.4, 'Light to medium'], [3.2, 'Medium'], [3.8, 'Medium to heavy'], [9, 'Heavy']];
export const weightWord = (w) => WEIGHT_WORDS.find(([m]) => w < m)[1];
export function gauge(w) {
  const on = Math.max(1, Math.min(5, Math.round(w)));
  return el('span', { class: 'gauge', 'aria-hidden': 'true' }, [1, 2, 3, 4, 5].map((i) => el('i', { class: i <= on ? 'on' : '' })));
}

const MODE_LABEL = {
  official_base_game: 'Built into the base game', official_download: 'Official download', official_app: 'Official app',
  official_expansion: 'Official expansion', fan_made: 'Fan-made variant', multi_handed: 'Play several hands yourself',
};
const RES_LABEL = { rulebook: 'Rulebook', faq: 'FAQ', publisher_rules: 'Publisher rules page', rules_summary: 'Rules summary', player_aid: 'Player aid', rules_discussion: 'Rules discussion' };
const RES_ORDER = ['rulebook', 'player_aid', 'rules_summary', 'publisher_rules', 'faq', 'rules_discussion'];
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

function link(href, ...kids) { return el('a', { class: 'item', href, target: '_blank', rel: 'noopener noreferrer' }, kids); }
function section(title, ...kids) { return el('section', { class: 'd-section' }, el('h3', { text: title }), kids); }

/** 754 s -> "12 min", 5400 s -> "1 hr 30 min" (1.58.4). */
const fmtLen = (s) => { const m = Math.round(s / 60); return s < 60 ? `${s} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`; };

function videoCard(v) {
  const id = ytId(v.url);
  const secs = id ? media.videoSecs(id) : 0;
  const meta = [el('span', { class: 'vt', text: v.title }), el('span', { class: 'vc' }, v.preferred_channel ? el('span', { class: 'star', 'aria-hidden': 'true', text: '★ ' }) : null, [v.channel, v.type].filter(Boolean).join(', '),
    v.published ? el('span', { class: 'vage', title: `About ${since(v.published)} (YouTube rounds this)`, text: ` · ${since(v.published)}` }) : null)];
  if (!id) return el('a', { class: 'video', href: v.url, target: '_blank', rel: 'noopener noreferrer' }, el('div', { class: 'thumb-v' }), meta);
  const b = el('button', { class: 'video', type: 'button', 'aria-label': `Play ${v.title}` },
    el('div', { class: 'thumb-v' },
      el('img', { src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }),
      secs ? el('span', { class: 'vlen', text: fmtLen(secs), title: `Length: ${fmtLen(secs)}` }) : null,
      el('div', { class: 'play' }, el('i', {}, (() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = '<path d="M7 4.5v15l13-7.5z"/>'; return s; })()))),
    meta);
  b.addEventListener('click', () => {
    const box = b.querySelector('.thumb-v');
    box.replaceChildren(el('iframe', {
      src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`, title: v.title, allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true,
    }));
  }, { once: true });
  return b;
}

/** View-only version of the status area: what the game is, in words, with nothing to press. */
function statusView(g, host_, rec, cur) {
  const chips = [el('span', { class: 'stat-chip' }, sprite(cur), status.STATUS_LABEL[cur])];
  if (cur === 'owned' && status.isCull(g.id)) chips.push(el('span', { class: 'stat-chip cull' }, sprite('cull'), status.cullReasonOf(g.id) ? `Cull: ${status.cullReasonOf(g.id)}` : 'Cull'));
  const rated = status.ratingOf(g.id);
  if (rated && cur !== 'wish') chips.push(el('span', { class: 'stat-chip plays' }, sprite('star'), `Rated ${rated} of 5, ${RATING_WORDS[rated].toLowerCase()}`));
  const n = status.playsOf(g.id);
  if (cur === 'owned' && n) chips.push(el('span', { class: 'stat-chip plays' }, sprite('played'), `Played ${n} time${n > 1 ? 's' : ''}, last ${ago(status.lastPlayed(g.id))}`));
  const bx = status.boxOf(g.id) || g.box || '';
  if (bx && bx !== 'random') chips.push(el('span', { class: 'stat-chip plays' }, sprite('owned'), `${status.BOX_LABEL[bx]} box`));
  host_.append(el('div', { class: 'statview' }, chips));
  if (cur === 'sold' || cur === 'given_away') host_.append(el('p', { class: 'note-line', text: `${cur === 'sold' ? 'Sold' : 'Given away'}${rec?.date ? ' on ' + fmtDate(rec.date) : ''}.` }));
  if (cur !== 'owned' && rec?.note) host_.append(el('p', { class: 'note-line', text: rec.note }));
}

/** The box size picker: your own size for this game's box, which the spine shelf draws. */
function boxRow(g) {
  const data = g.box || '';
  const cur = status.boxOf(g.id);
  const sel = el('select', { id: 'dBox', 'aria-label': 'Box size on the spine shelf' },
    el('option', { value: '', text: data ? `As in the game data (${status.BOX_LABEL[data]})` : 'As in the game data (not set)' }),
    ...status.BOX_SIZES.map((v) => el('option', { value: v, text: status.BOX_LABEL[v] })),
    el('option', { value: 'random', text: 'Random' }));
  sel.value = cur;
  sel.addEventListener('change', async () => {
    try {
      await status.setBox(g.id, sel.value);
      toast(sel.value ? `Box size: ${status.BOX_LABEL[sel.value]}` : 'Box size follows the game data again', 2500);
    } catch (e) { toast(e.message || 'Could not change the box size.'); sel.value = status.boxOf(g.id); }
  });
  return el('div', { class: 'boxrow' }, sprite('owned', 'ic'), el('label', { for: 'dBox', text: 'Box size' }), sel);
}

/** The game's title, and a war banner on the cover's bottom-right corner when it is playable solo (1.57.8; on the title
 *  1.57.5-1.57.7): "Official solo", or "Fan-made solo" (1.57.6) when the game officially needs 2 or more players and has no
 *  official solo mode: a fan variant in the game data, or your own Yes. */
function paintTitle(g, full = currentFull) {
  $('#dTitle').textContent = g.title;
  paintCopyStamp(g);                                              // the copy stamp, on the cover's bottom-left corner (1.61.2)
  const art = $('#dCoverArt');
  const prev = art.querySelector('.solo-ribbon');
  if (g.solo !== true) { prev?.remove(); return; }
  // your own say wins (1.57.9); otherwise: fan-made when the box needs 2+ and no solo mode is official, and "via app" when every
  // official solo mode in the research needs an app (e.g. Clank! Catacombs)
  const kind = status.soloKindOf(g.id);
  const auto = Number(g.players?.[0]) > 1 && !/^official/.test(g.soloStatus || '') ? 'fan' : 'official';
  const offModes = (full?.solo?.modes || []).filter((m) => /^official/.test(m.type || ''));
  const appAuto = auto === 'official' && Number(g.players?.[0]) > 1 && offModes.length > 0 && offModes.every((m) => m.requires_app || /app/.test(m.type || ''));
  const k = kind || (appAuto ? 'app' : auto);
  const fan = k === 'fan';
  if (prev?.dataset.k === k) return;                               // the same banner: keep it (and its entrance, 1.58.1)
  const planting = prev?.classList.contains('plant') ? prev.style.getPropertyValue('--plant-delay') : null;
  prev?.remove();
  art.append(el('span', { class: `solo-ribbon${fan ? ' fan' : ''}${planting !== null ? ' plant' : ''}`, 'data-k': k, style: planting !== null ? `--plant-delay:${planting}` : '', title: fan ? 'Fan-made solo: solo through a fan-made variant' : k === 'app' ? 'Official solo through the publisher’s app' : 'Official solo: the game has its own solo mode' },
    el('span', { class: 'sr-face' }, el('small', { text: fan ? 'Fan-made' : 'Official' }), el('b', { text: 'Solo' }), k === 'app' ? el('small', { class: 'sr-via', text: 'via app' }) : null), el('i', { class: 'sr-ring', 'aria-hidden': 'true' })));
}

/** Genuine, bootleg or print-and-play (1.59.0): a rubber stamp pressed over the cover's bottom-left corner (1.61.2),
 *  a little fainter for genuine, the default. `press` plays the stamping. */
function paintCopyStamp(g, press = false) {
  const art = $('#dCoverArt');
  art.querySelector('.copy-stamp')?.remove();
  const kind = status.copyOf(g.id);
  const s = copyStamp(kind);
  if (kind === 'genuine') s.classList.add('faint');
  art.append(s);
  artInset();
  if (press && !REDUCED.matches) { s.classList.add('press'); s.addEventListener('animationend', () => s.classList.remove('press'), { once: true }); }
}

/** The cover picture is fitted inside its box (object-fit: contain), so a tall box art leaves bare strips at the sides
 *  and a wide one at the top and bottom. --art-x / --art-y give how far in the picture itself starts, so the stamp sits
 *  on the picture and never on those strips (1.61.3). */
let artWatch = null;
function artInset() {
  const img = $('#dCoverImg'), art = $('#dCoverArt');
  if (!img || !art) return;
  const fit = () => {
    const w = img.clientWidth, h = img.clientHeight, nw = img.naturalWidth, nh = img.naturalHeight;
    const k = nw && nh ? Math.min(w / nw, h / nh) : 1;
    art.style.setProperty('--art-x', `${nw ? Math.max(0, (w - nw * k) / 2) : 0}px`);
    art.style.setProperty('--art-y', `${nh ? Math.max(0, (h - nh * k) / 2) : 0}px`);
  };
  if (!artWatch) {
    img.addEventListener('load', fit);
    if (typeof ResizeObserver !== 'undefined') { artWatch = new ResizeObserver(fit); artWatch.observe(img); } else artWatch = true;
  }
  fit();
}

/** The picker for it, under Playable solo while editing. */
function copyRow(g) {
  const sel = el('select', { id: 'dCopy', 'aria-label': 'Genuine, bootleg or print and play' },
    status.COPY_KINDS.map((k) => el('option', { value: k, text: k === 'genuine' ? 'Genuine (publisher copy)' : COPY_KINDS[k].label })));
  sel.value = status.copyOf(g.id);
  sel.addEventListener('change', async () => {
    try { await status.setCopy(g.id, sel.value); paintCopyStamp(g, true); toast(`Marked ${COPY_KINDS[sel.value].label.toLowerCase()}`, 2500); }
    catch (e) { toast(e.message || 'Could not change this.'); sel.value = status.copyOf(g.id); }
  });
  return el('div', { class: 'boxrow' }, sprite('owned', 'ic'), el('label', { for: 'dCopy', text: 'Copy' }), sel);
}

/** Playable solo, your own say (1.57.4): follow BGG / the game data, or set it yourself (a fan-made solo variant). */
function soloRow(g) {
  const auto = 'soloAuto' in g ? g.soloAuto : g.solo;
  const sel = el('select', { id: 'dSolo', 'aria-label': 'Playable solo' },
    el('option', { value: '', text: `${g.wishOnly ? 'As on BoardGameGeek' : 'As in the game data'} (${auto === true ? 'yes' : 'no'})` }),
    el('option', { value: 'official', text: 'Yes, official solo' }),
    el('option', { value: 'app', text: 'Yes, official solo via app' }),
    el('option', { value: 'fan', text: 'Yes, fan-made solo' }),
    el('option', { value: 'no', text: 'No, not solo' }));
  const current = () => { const o = status.soloOf(g.id); return o === false ? 'no' : o === true ? (status.soloKindOf(g.id) || (Number(g.players?.[0]) > 1 ? 'fan' : 'official')) : ''; };
  sel.value = current();
  const said = { official: 'Marked official solo', app: 'Marked official solo via app', fan: 'Marked fan-made solo', no: 'Marked not solo', '': 'Playable solo follows the game data again' };
  sel.addEventListener('change', async () => {
    try {
      await status.setSolo(g.id, sel.value === 'no' ? false : sel.value);
      paintTitle(g);                                                // the banner follows at once
      plantBanner(0);                                               // and is planted again (1.58.1)
      toast(said[sel.value], 2500);
    } catch (e) { toast(e.message || 'Could not change this.'); sel.value = current(); }
  });
  return el('div', { class: 'boxrow' }, sprite('solo', 'ic'), el('label', { for: 'dSolo', text: 'Playable solo' }), sel);
}

/** The solo banner is planted on the cover's corner (1.58.1): where it stays (no drop since 1.58.2), it knocks the cover, and its cloth unrolls and flutters. */
function plantBanner(delay = 0) {
  const b = $('#dCoverArt')?.querySelector('.solo-ribbon'), art = $('#dCoverArt');
  if (!b) return;
  b.classList.remove('plant'); art.classList.remove('bthud');
  if (REDUCED.matches) return;
  void b.offsetWidth;
  b.style.setProperty('--plant-delay', `${delay}ms`); art.style.setProperty('--plant-delay', `${delay}ms`);
  b.classList.add('plant'); art.classList.add('bthud');
  sfx('bannerPlant', delay);
  b.addEventListener('animationend', (ev) => { if (ev.target === b) { b.classList.remove('plant'); art.classList.remove('bthud'); } });
}

/** The page's entrance: the star drops first, then the solo banner is planted once the star has landed (1.58.1). */
function entrance(delay) {
  dropStar(delay);
  plantBanner(delay + ($('#dRateStar').hidden || REDUCED.matches ? 0 : 900));        // just after the star lands (1.58.2)
}

/** The star falls from above and lands on the cover with a thud; the cover jolts. `delay` waits for the page to settle first. */
function dropStar(delay = 0) {
  const star = $('#dRateStar'), art = $('#dCoverArt');
  star.classList.remove('drop'); art.classList.remove('thud');
  if (star.hidden || REDUCED.matches) return;
  void star.offsetWidth;
  for (const e of [star, art]) e.style.setProperty('--drop-delay', `${delay}ms`);
  star.classList.add('drop'); art.classList.add('thud');
  sfx('starDrop', delay);
  star.addEventListener('animationend', (ev) => { if (ev.target === star) { star.classList.remove('drop'); art.classList.remove('thud'); } }, { once: true });
}

/** A gold star on the cover's top left corner for a game you rated 4 or 5 stars. */
function paintRateStar(g, pop = false) {
  const star = $('#dRateStar');
  const n = status.ratingOf(g.id);
  const on = n >= 4 && status.statusOf(g.id) !== 'wish';
  star.hidden = !on;
  star.classList.remove('drop');
  if (!on) return;
  star.querySelector('.cs-num').textContent = String(n);
  star.dataset.n = String(n);
  if (pop) dropStar(0);                                          // it drops onto the cover when you give the rating
}

/** Five tappable stars: your own rating. Tap the star you mean; tap the same one again to take the rating off. */
function ratingRow(g) {
  const hint = el('span', { class: 'rate-hint', 'aria-live': 'polite' });
  const group = el('div', { class: 'stars', role: 'radiogroup', 'aria-label': 'Your rating' });
  const btns = [1, 2, 3, 4, 5].map((n) => el('button', {
    type: 'button', role: 'radio', 'aria-label': `${n} star${n > 1 ? 's' : ''}, ${RATING_WORDS[n]}`, 'data-tip': RATING_WORDS[n],
    onclick: async () => {
      const now = status.ratingOf(g.id);
      try { await status.setRating(g.id, now === n ? 0 : n); } catch (e) { toast(e.message || 'That did not save.'); return; }
      paint();
      paintRateStar(g, true);
    },
  }, sprite('star', 'ic')));
  const paint = () => {
    const n = status.ratingOf(g.id);
    btns.forEach((b, i) => { b.classList.toggle('on', i < n); b.setAttribute('aria-checked', String(i + 1 === n)); b.classList.remove('pv'); });
    hint.textContent = n ? `${n} of 5, ${RATING_WORDS[n].toLowerCase()}` : 'Not rated yet';
  };
  btns.forEach((b, i) => b.addEventListener('mouseenter', () => btns.forEach((x, j) => x.classList.toggle('pv', j <= i))));
  group.addEventListener('mouseleave', () => btns.forEach((x) => x.classList.remove('pv')));
  group.append(...btns);
  paint();
  return el('div', { class: 'raterow' }, el('span', { class: 'lbl', text: 'Your rating' }), group, hint);
}

/** The sticky note stuck on the cover's top right corner: CULL while a game is on the cull list, SOLD or GIVEN AWAY once it has left. */
const NOTE_WORD = { cull: 'CULL', sold: 'SOLD', given_away: 'GIVEN AWAY' };
function paintCullNote(g, pop = false) {
  const note = $('#dCullNote');
  const st = status.statusOf(g.id);
  const kind = st === 'owned' ? (status.isCull(g.id) ? 'cull' : '') : (NOTE_WORD[st] ? st : '');
  note.hidden = !kind;
  note.classList.remove('pop');
  if (!kind) return;
  note.textContent = NOTE_WORD[kind];
  note.dataset.kind = kind;
  if (pop && !REDUCED.matches) { void note.offsetWidth; note.classList.add('pop'); }       // slaps on when the status changes
}

function statusBlock(g) {
  const host_ = $('#dStatus');
  paintCullNote(g);
  paintRateStar(g);
  host_.replaceChildren();
  const rec = status.get(g.id);
  const cur = status.statusOf(g.id);
  if (isSimple()) { statusView(g, host_, rec, cur); return; }
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Ownership status' },
    status.STATUSES.map((s) => el('button', {
      type: 'button', 'aria-pressed': String(s === cur), 'aria-label': status.STATUS_LABEL[s], 'data-tip': status.STATUS_LABEL[s],
      onclick: async () => {
        if (s === cur) return;
        const keep = status.get(g.id);
        const dated = s === 'sold' || s === 'given_away';
        try {
          await status.set(g.id, s, { date: dated ? (keep?.date || todayISO()) : '', note: keep?.note || '' });
        } catch (e) { toast(e.message || 'That change did not save.'); console.error(e); return; }
        // show the change first; the stamp, sound and toast are extras and must never stop the page from updating
        statusBlock(g);
        paintCullNote(g, true);
        $('#dCover').classList.toggle('gone', s === 'sold' || s === 'given_away');
        try {
          toast(s === 'owned' ? 'Marked as owned' : s === 'wish' ? 'Added to your wish list' : `Marked as ${status.STATUS_LABEL[s].toLowerCase()}`);
          stamp(s === 'owned' && cur === 'wish' ? 'got' : s, $('#dCover'));
          if (s === 'owned' && cur === 'wish') { confetti($('#dCover')); sfx('fanfare'); }          // the game you wanted has arrived
        } catch (e) { console.warn(e); }
      },
    }, sprite(s), el('span', { class: 'lab', text: status.STATUS_LABEL[s] }))));
  host_.append(seg);
  if (cur !== 'wish') host_.append(ratingRow(g));          // a game you want has not been played, so there is nothing to rate yet
  if (cur === 'wish') {
    const note = el('input', { type: 'text', value: rec?.note || '', placeholder: 'Price, shop, who recommended it', 'aria-label': 'Note', maxlength: 200 });
    note.addEventListener('change', () => status.set(g.id, 'wish', { note: note.value }));
    host_.append(el('div', { class: 'row single' }, note), el('p', { class: 'note-line', text: 'On your wish list. Mark it Owned when it arrives.' }));
  } else if (cur !== 'owned') {
    const date = el('input', { type: 'date', value: rec?.date || todayISO(), 'aria-label': cur === 'sold' ? 'Date sold' : 'Date given away' });
    const note = el('input', { type: 'text', value: rec?.note || '', placeholder: cur === 'sold' ? 'Who bought it, price, anything to remember' : 'Who got it, and why', 'aria-label': 'Note', maxlength: 200 });
    const save = () => status.set(g.id, cur, { date: date.value, note: note.value }).then(() => { line.textContent = summary(); });
    date.addEventListener('change', save);
    note.addEventListener('change', save);
    const summary = () => `${cur === 'sold' ? 'Sold' : 'Given away'}${date.value ? ' on ' + fmtDate(date.value) : ''}.`;
    const line = el('p', { class: 'note-line', text: summary() });
    host_.append(el('div', { class: 'row' }, date, note), line);
  } else {
    let culled = status.isCull(g.id);
    const noteEl = el('p', { class: 'note-line' });
    const sw = el('button', { type: 'button', class: 'cullbtn switch', role: 'switch' },
      el('span', { class: 'track', 'aria-hidden': 'true' }, el('i', { class: 'thumb' })),
      sprite('cull', 'ic sw-ic'), el('span', { class: 'sw-label', text: 'Cull' }));
    const why = el('button', { type: 'button', class: 'whybtn', 'data-tip': 'Change the reason' });
    const paint = () => {
      sw.setAttribute('aria-checked', String(culled));
      noteEl.textContent = culled ? 'On your cull list. Sell it or give it away when you are ready, then change the status.' : 'On the shelf. Change the status when it leaves.';
      why.hidden = !culled;
      paintCullNote(g);
      const r = status.cullReasonOf(g.id);
      why.classList.toggle('empty', !r);
      why.textContent = r ? `“${r}”` : 'Add a reason';
      why.setAttribute('aria-label', r ? `Reason: ${r}. Change it.` : 'Add a reason for culling this game');
    };
    sw.onclick = async () => {
      if (sw.dataset.busy) return;                  // not disabled, so the keyboard focus stays on the switch
      sw.dataset.busy = '1';
      const next = !culled;
      try {
        const reason = next ? await askCullReason(g.title) : undefined;
        if (reason === null) return;                // the window was closed: leave it as it was
        await status.setCull(g.id, next, reason);
        culled = next; paint(); paintCullNote(g, next);      // show the change first; the extras below must never stop the page from updating
        try {
          stamp(next ? 'cull' : 'keep', $('#dCover'));
          if (next) toast('On the cull list. Hidden once you close this page.', 7000, { label: 'Undo', fn: async () => { await status.setCull(g.id, false); culled = false; paint(); } });
          else toast('Taken off your cull list');
        } catch (e) { console.warn(e); }
      } catch (e) { toast(e.message || 'That change did not save.'); console.error(e); }
      finally { delete sw.dataset.busy; }
    };
    why.onclick = async () => {
      try {
        const reason = await askCullReason(g.title, status.cullReasonOf(g.id));
        if (reason === null) return;
        await status.setCull(g.id, true, reason); paint();
      } catch (e) { toast(e.message || 'That change did not save.'); console.error(e); }
    };
    paint();
    // play log: one tap adds a play today
    const playLine = el('span', { class: 'play-line', 'aria-live': 'polite' });
    const playBtn = el('button', { type: 'button', class: 'btn ghost' }, sprite('played', 'ic'), 'Played it');
    const minus = el('button', { type: 'button', class: 'pl-minus', 'aria-label': 'Remove one play', 'data-tip': 'Remove one play' }, '−');
    const paintPlays = () => {
      const n = status.playsOf(g.id), last = status.lastPlayed(g.id);
      playLine.textContent = n ? `Played ${n} time${n > 1 ? 's' : ''}, last ${ago(last)}` : 'Not played yet';
      minus.hidden = !n;
    };
    playBtn.onclick = async () => {
      const undo = await status.logPlay(g.id);
      paintPlays(); stamp('played', $('#dCover'));
      toast('Play logged', 6000, { label: 'Undo', fn: async () => { await undo(); paintPlays(); } });
    };
    minus.onclick = async () => { await status.unlogPlay(g.id); paintPlays(); };
    paintPlays();
    host_.append(el('div', { class: 'cullrow' }, sw, why), noteEl, el('div', { class: 'playrow' }, playBtn, playLine, minus));
  }
  host_.append(boxRow(g));       // games added in the app too (until 1.40.2 they had no picker)
  host_.append(soloRow(g));      // your own say on Playable solo (1.57.4)
  host_.append(copyRow(g));      // genuine, bootleg or print-and-play (1.59.0)
}

// ---- small icons -------------------------------------------------------------
function icon(d, fill_ = false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<path d="${d}"${fill_ ? ' class="f"' : ''}/>`;
  return svg;
}
const ICON_X = 'M6 6l12 12M18 6L6 18';
const ICON_PLUS = 'M12 5v14M5 12h14';
const removeBtn = (label, fn) => el('button', { class: 'x', type: 'button', 'aria-label': label, title: label, onclick: (e) => { e.stopPropagation(); fn(); } }, icon(ICON_X));

// ---- photos ------------------------------------------------------------------
function photosSection(g) {
  const sec = el('section', { class: 'd-section', id: 'secPhotos' }, el('h3', { text: 'Photos' }));
  return sec;
}

async function renderPhotos(g) {
  const sec = $('#secPhotos');
  if (!sec || !current || current.id !== g.id) return;
  const entries = [];
  if (g.hasGallery && !media.isHidden(g.id, 'gallery')) {
    const u = await images.getUrl('gallery', g);
    entries.push({ kind: 'bgg', url: u || g.galleryUrl, hotlink: !u, caption: 'From BoardGameGeek', remove: () => hideGallery(g) });
  }
  for (const rec of media.photos(g.id)) {
    entries.push({ kind: 'mine', rec, url: await media.photoUrl(rec), caption: `Added ${fmtDate(rec.added_at)}`, remove: () => removeMine(rec) });
  }
  if (!current || current.id !== g.id) return;
  const grid = el('div', { class: 'pgrid' });
  entries.forEach((e, i) => {
    const img = el('img', { src: e.url || '', alt: `${g.title} photo ${i + 1}`, loading: 'lazy', draggable: 'false' });
    if (e.hotlink) img.referrerPolicy = 'no-referrer';
    grid.append(el('figure', { class: 'ptile' },
      el('button', { class: 'pimg', type: 'button', 'aria-label': `View photo ${i + 1}`, onclick: () => openLightbox(entries, i) }, img),
      e.kind === 'bgg' ? el('span', { class: 'ptag', text: 'BoardGameGeek' }) : null,
      isSimple() ? null : removeBtn(e.kind === 'bgg' ? 'Hide this photo for good' : 'Remove this photo', e.remove)));
  });
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  input.addEventListener('change', () => { const f = [...input.files]; input.value = ''; addFiles(f); });
  if (!isSimple()) grid.append(el('button', { class: 'pdrop', type: 'button', onclick: () => input.click() }, icon(ICON_PLUS), el('span', { text: 'Add photos' }), el('small', { text: 'Drop them on this tab, paste, or tap to choose' })), input);
  setTabCount('photos', entries.length);
  fill(sec, el('h3', { text: 'Photos' }), entries.length || !isSimple() ? grid : null,
    entries.length ? null : el('p', { class: 'quiet', style: 'margin-top:10px', text: isSimple() ? 'No photos yet.' : 'No photos yet. Add your own shots of the box, the table or the components.' }));
}

async function removeMine(rec) {
  const undo = await media.removePhoto(rec);
  toast('Photo removed', 7000, { label: 'Undo', fn: undo });
}
async function hideGallery(g) {
  if (confirm('Hide the BoardGameGeek photo for good? It will not come back.')) { await media.hideBuiltIn(g.id, 'gallery'); toast('Photo hidden'); }
}

export async function addFiles(files) {
  if (!open || !current || isSimple()) return;
  const imgs = files.filter((f) => f.type.startsWith('image/'));
  if (!imgs.length) { toast('Only image files can be added here.'); return; }
  toast(`Adding ${imgs.length} photo${imgs.length > 1 ? 's' : ''}…`, 1400);
  const { added, failed } = await media.addPhotos(current.id, imgs);
  if (added.length) { setTab('photos'); toast(`${added.length} photo${added.length > 1 ? 's' : ''} added`); }
  if (failed.length) toast(`Could not read ${failed.length} file${failed.length > 1 ? 's' : ''} (${failed.slice(0, 2).join(', ')}). HEIC photos may need converting to JPEG first.`, 6500);
}

// ---- viewer ------------------------------------------------------------------
function openLightbox(entries, start) {
  let i = start;
  const img = el('img', { alt: '' });
  const cap = el('p', { class: 'lb-cap' });
  const prev = el('button', { class: 'lb-nav prev', type: 'button', 'aria-label': 'Previous photo', onclick: () => go(-1) }, icon('M15 5l-7 7 7 7'));
  const next = el('button', { class: 'lb-nav next', type: 'button', 'aria-label': 'Next photo', onclick: () => go(1) }, icon('M9 5l7 7-7 7'));
  const closeB = el('button', { class: 'close lb-close', type: 'button', 'aria-label': 'Close viewer', onclick: () => done() }, icon(ICON_X));
  const wrap = el('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo viewer' }, img, cap, prev, next, closeB);
  const show = () => {
    img.src = entries[i].url || '';
    if (entries[i].hotlink) img.referrerPolicy = 'no-referrer';
    cap.textContent = `${i + 1} of ${entries.length}. ${entries[i].caption}`;
    prev.hidden = next.hidden = entries.length < 2;
  };
  const go = (d) => { i = (i + d + entries.length) % entries.length; show(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); done(); }
    else if (e.key === 'ArrowRight') { e.stopPropagation(); go(1); }
    else if (e.key === 'ArrowLeft') { e.stopPropagation(); go(-1); }
  };
  const done = () => { window.removeEventListener('keydown', onKey, true); wrap.remove(); };
  wrap.addEventListener('click', (e) => { if (e.target === wrap) done(); });
  window.addEventListener('keydown', onKey, true);
  root.append(wrap);
  show();
  closeB.focus({ preventScroll: true });
}

// ---- videos ------------------------------------------------------------------
function videosSection() {
  return el('section', { class: 'd-section', id: 'secVideos' }, el('h3', { text: 'Videos' }));
}

function renderVideos(g) {
  const sec = $('#secVideos');
  if (!sec || !currentFull || !current || current.id !== g.id) return;
  const items = [];
  for (const v of currentFull.videos || []) {
    const yid = ytId(v.url);
    const hk = `v:${yid || v.url}`;
    if (media.isHidden(g.id, hk)) continue;
    items.push({ v, remove: async () => { if (confirm('Remove this video? Find videos again may bring it back later.')) { await media.hideBuiltIn(g.id, hk); toast('Video removed'); } } });
  }
  for (const rec of media.videos(g.id)) {
    items.push({
      v: { url: rec.url, title: rec.title, channel: rec.channel, type: 'Added by you', preferred_channel: false, published: rec.published },
      remove: async () => { const undo = await media.removeVideo(rec); toast('Video removed', 7000, { label: 'Undo', fn: undo }); },
    });
  }
  const input = el('input', { type: 'url', placeholder: 'Paste a YouTube link', 'aria-label': 'YouTube link', inputmode: 'url', autocomplete: 'off', spellcheck: 'false' });
  const msg = el('p', { class: 'form-msg', role: 'alert' });
  const btn = el('button', { class: 'btn', type: 'submit', text: 'Add video' });
  const form = el('form', { class: 'addvideo' }, input, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = input.value.trim();
    if (!url) return;
    msg.textContent = '';
    btn.disabled = true;
    try {
      const yid = ytId(url);
      if (!yid) throw new Error('That does not look like a YouTube link. Copy the address from the video’s Share button.');
      if ((currentFull.videos || []).some((v) => ytId(v.url) === yid && !media.isHidden(g.id, `v:${yid}`))) throw new Error('That video is already listed for this game.');
      const info = await media.lookupYouTube(url);
      await media.addVideo(g.id, url, info || {});
      toast('Video added');
      input.value = '';
      // oEmbed has no publish date, so ask the helper for it from the video's page; the age shows once it arrives (1.49.8)
      if (deps?.lookupOn?.() && deps.videoDate) deps.videoDate(yid).then((d) => d && media.notePublished(g.id, yid, d)).catch(() => {});
    } catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; }
  });
  items.sort((x, y) => byNewest(x.v, y.v));                       // newest first (1.49.1)
  fillVideoLengths(g, items.map((it) => it.v));                   // lengths for the thumbnails (1.58.4)
  setTabCount('videos', items.length);
  // "Find videos again" (1.46.5): ask the helper for this game's best how-to and review videos now, and add the ones
  // not listed yet. Nothing is removed; videos you removed before may come back (1.48.4).
  const again = !isSimple() && deps?.lookupOn?.() ? el('button', { class: 'btn ghost small', type: 'button', text: 'Find videos again' }) : null;
  if (again) again.onclick = async () => {
    again.disabled = true; again.textContent = 'Searching YouTube…'; msg.textContent = '';
    try {
      const r = await deps.findVideos(g.title);
      // what the game shows now (built in, not hidden; and yours), then up to VIDEO_LIMIT (30) in all, plus channels it has nothing from yet
      const existing = [...(currentFull.videos || []).filter((v) => !media.isHidden(g.id, `v:${ytId(v.url) || v.url}`)).map((v) => ({ id: ytId(v.url), channel: v.channel })),
        ...media.videos(g.id).map((v) => ({ id: v.id, channel: v.channel }))];
      let n = 0;
      const found = [...(r.howto || []), ...(r.review || [])];
      for (const x of found) if (x.published_at) await media.notePublished(g.id, x.id, x.published_at);   // dates for videos already here
      await media.noteVideoSecs(g.id, Object.fromEntries(found.filter((x) => x.secs).map((x) => [x.id, x.secs])));   // and lengths (1.58.4)
      for (const x of media.pickNewVideos(g.id, existing, found)) {
        try { await media.addVideo(g.id, `https://www.youtube.com/watch?v=${x.id}`, { title: x.title, channel: x.channel, published: x.published_at }); n++; } catch { /* already there */ }
      }
      toast(n ? `Added ${n} video${n > 1 ? 's' : ''}` : `No new videos to add: they are already here, the game has ${media.VIDEO_LIMIT} or more and the rest come from channels it already has, or your channels have not covered it.`, 5000);
    } catch (err) { msg.textContent = `Could not search YouTube: ${err.message || 'unknown error'}`; }
    finally { again.disabled = false; again.textContent = 'Find videos again'; }
  };
  fill(sec, el('h3', { text: 'Videos' }),
    items.length
      ? el('div', { class: 'videos' }, items.map((it) => el('div', { class: 'vitem' }, videoCard(it.v), howToToggle(g, it.v), isSimple() ? null : removeBtn('Remove this video', it.remove))))
      : el('p', { class: 'quiet', text: 'No videos yet.' }),
    isSimple() ? null : form, again ? el('div', { class: 'btns', style: 'margin-top:8px' }, again) : null, isSimple() ? null : msg);
}

// ---- apps (1.50.0; icons 1.52.0) ------------------------------------------------------------
// Digital versions, companion apps and fan-made versions of a game: links you paste, plus "Find apps", which asks the
// helper what BoardGameGeek, Board Game Arena, Steam, the App Store and GitHub know. Found links are only suggestions
// until you press Add. Each link is an icon tile, its name and one short line; the long description is its tooltip.
const APP_KIND = { bga: 'Board Game Arena', steam: 'Steam', ios: 'App Store', android: 'Google Play', tts: 'Tabletop Simulator',
  tabletopia: 'Tabletopia', vgg: 'Digital version', fan: 'Fan-made', web: 'Website' };
const APP_ICON = { bga: 'app_browser', steam: 'app_gamepad', ios: 'app_phone', android: 'app_phone', tts: 'app_cube',
  tabletopia: 'app_table', vgg: 'app_card', fan: 'app_fan', web: 'app_link' };
const APP_ORDER = Object.keys(APP_KIND);
// BGG's "Digital Implementations: <name>" -> our kind, for the little platform chips after Find apps
const BGG_PLATFORM = { 'board game arena': 'bga', steam: 'steam', 'apple app store': 'ios', 'google play': 'android',
  'tabletop simulator mod (tts)': 'tts', tabletopia: 'tabletopia' };
const appFinds = new Map();                 // game id -> { busy } | { result } | { err }, for this visit only
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

function appsNodes(g) {
  if (isSimple() && !media.apps(g.id).length) return [];      // view only and nothing added: no tab
  return [el('section', { class: 'd-section', id: 'secApps' }, el('h3', { text: 'Apps and digital versions' }))];
}

/** The one short line under a link's name: where it is, plus the one detail worth seeing (stars, maker). */
function appMeta(kind, note, url) {
  const where = APP_KIND[kind] || hostOf(url) || 'Website';
  if (kind === 'fan') { const st = /★\s*(\d+)/.exec(note || ''); return st ? `${where} · ★ ${st[1]}` : where; }
  if (kind === 'ios' && note) return `${where} · ${note.split(' · ')[0]}`;
  if (kind === 'web') return hostOf(url) || where;
  return where;
}

function appLink(kind, title, url, note) {
  return el('a', { class: 'applink', href: url, target: '_blank', rel: 'noopener noreferrer', title: [title, note].filter(Boolean).join('\n') },
    el('span', { class: `atile k-${kind}` }, sprite(APP_ICON[kind] || 'app_link')),
    el('span', { class: 'at', text: title }),
    el('small', { text: appMeta(kind, note, url) }));
}

function renderApps(g) {
  const sec = $('#secApps');
  if (!sec || !current || current.id !== g.id) return;
  const mine = media.apps(g.id).sort((a, b) => APP_ORDER.indexOf(a.app_kind) - APP_ORDER.indexOf(b.app_kind));
  setTabCount('apps', mine.length);
  // two groups (1.51.0): play without the physical game, or use with it; one tap moves a link to the other group
  const card = (r) => {
    const use = media.useOf(r), to = use === 'companion' ? 'Play digitally' : 'Companion';
    return el('div', { class: 'appitem' }, appLink(r.app_kind, r.title, r.url, r.note),
      isSimple() ? null : el('button', { class: 'usebtn', type: 'button', 'aria-label': `Move to ${to}`, title: `Move to ${to}`,
        onclick: (e) => { e.stopPropagation(); media.setAppUse(r, use === 'companion' ? 'digital' : 'companion'); } }, sprite('swap')),
      isSimple() ? null : removeBtn('Remove this link', async () => { const undo = await media.removeApp(r); toast('Link removed', 7000, { label: 'Undo', fn: undo }); }));
  };
  const group = (use, ic, head, tip) => {
    const rs = mine.filter((r) => media.useOf(r) === use);
    return rs.length ? el('div', { class: 'appgroup' },
      el('h4', { title: tip }, el('span', { class: `gico g-${use}` }, sprite(ic)), el('span', { text: head }), el('span', { class: 'gn', text: String(rs.length) })),
      el('div', { class: 'applist' }, rs.map(card))) : null;
  };
  const list = mine.length
    ? el('div', { class: 'appgroups' }, group('digital', 'grp_digital', 'Play digitally', 'No physical game needed'),
      group('companion', 'grp_companion', 'Companion', 'Use with the physical game'))
    : el('p', { class: 'quiet', text: 'No apps or digital versions yet.' });
  if (isSimple()) { fill(sec, el('h3', { text: 'Apps and digital versions' }), list); return; }

  const msg = el('p', { class: 'form-msg', role: 'alert' });
  const url = el('input', { type: 'url', placeholder: 'Paste a link', 'aria-label': 'Link to an app, store page or digital version', inputmode: 'url', autocomplete: 'off', spellcheck: 'false' });
  const name = el('input', { type: 'text', placeholder: 'Name (optional)', 'aria-label': 'Name for the link', autocomplete: 'off', class: 'appname' });
  const btn = el('button', { class: 'btn', type: 'submit', text: 'Add' });
  const form = el('form', { class: 'addvideo addapp' }, url, name, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!url.value.trim()) return;
    msg.textContent = ''; btn.disabled = true;
    try { await media.addApp(g.id, { url: url.value, title: name.value }); toast('Link added'); }
    catch (err) { msg.textContent = err.message; btn.disabled = false; }
  });

  const st = appFinds.get(g.id);
  let findBtn = null;
  if (deps?.lookupOn?.() && deps.findApps) {
    findBtn = el('button', { class: 'btn ghost small', type: 'button', text: st?.busy ? 'Searching…' : st ? 'Find apps again' : 'Find apps' });
    findBtn.disabled = !!st?.busy;
    findBtn.onclick = async () => {
      appFinds.set(g.id, { busy: true }); renderApps(g);
      try { appFinds.set(g.id, { result: await deps.findApps(g.title, g.bgg || '') }); }
      catch (err) { appFinds.set(g.id, { err: err.message || 'unknown error' }); }
      renderApps(g);
    };
  }
  fill(sec, el('h3', { text: 'Apps and digital versions' }), list, form, msg,
    findBtn ? el('div', { class: 'btns', style: 'margin-top:8px' }, findBtn) : null, appFindResults(g, st));
}

const chip = (ic, text, tip = '') => el('span', { class: 'achip', title: tip || text }, sprite(ic), el('span', { text }));

function appFindResults(g, st) {
  if (!st || st.busy) return null;
  if (st.err) return el('p', { class: 'form-msg', text: `Could not search: ${st.err}` });
  const r = st.result, out = [];
  const b = r.bgg;
  if (b) {
    const chips = [...b.platforms.map((p) => chip(APP_ICON[BGG_PLATFORM[p.toLowerCase()]] || 'app_link', p.replace(/\s*\(TTS\)$/i, '').replace(/ Mod$/i, ''))),
      ...(b.hybrid.length ? [chip('grp_companion', 'App required', b.hybrid.join(', '))] : [])];
    out.push(el('div', { class: 'appbgg' }, el('b', { text: 'On BoardGameGeek' }), chips.length ? chips : el('span', { class: 'quiet', text: 'no digital versions' })));
  }
  const fresh = r.found.filter((x) => !media.hasApp(g.id, x.url));
  const have = r.found.length - fresh.length;
  if (fresh.length) {
    out.push(el('div', { class: 'appsugs' }, fresh.map((x) => {
      const add = el('button', { class: 'btn small', type: 'button', text: 'Add' });
      add.onclick = async () => { add.disabled = true; try { await media.addApp(g.id, { url: x.url, title: x.title, note: x.note, kind: x.kind, use: x.use }); toast('Link added'); } catch (err) { toast(err.message); add.disabled = false; } };
      return el('div', { class: 'appsug' }, appLink(x.kind, x.title, x.url, x.note),
        el('span', { class: `conf ${x.sure ? 'sure' : ''}`, title: x.sure ? 'Confirmed by BoardGameGeek or Board Game Arena' : 'Matched by name only: open it to check' }, sprite(x.sure ? 'conf_ok' : 'conf_q')),
        el('span', { class: `gico small g-${x.use}`, title: x.use === 'companion' ? 'Companion: use with the physical game' : 'Play digitally' }, sprite(x.use === 'companion' ? 'grp_companion' : 'grp_digital')),
        add);
    })));
  }
  if (!fresh.length) out.push(el('p', { class: 'quiet', text: have ? 'Everything found is already added.' : 'Nothing found.' }));
  else if (have) out.push(el('p', { class: 'quiet', text: `${have} more already added.` }));
  if (r.search?.length) out.push(el('div', { class: 'btns' },
    r.search.map((s) => el('a', { class: 'btn ghost small', href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.title }, sprite(APP_ICON[s.kind] || 'app_link'), el('span', { text: `${APP_KIND[s.kind] || 'Search'} ↗` })))));
  if (r.errors?.length) out.push(el('p', { class: 'quiet', text: `Not checked: ${r.errors.map((e) => e.split(':')[0]).join(', ')}.` }));
  return el('div', { class: 'appfind' }, out);
}

media.onChange((game) => {
  if (open && current && current.id === game) { renderPhotos(current); renderVideos(current); renderHowVideos(current); renderApps(current); showCover(current); }
});

// ---- the box cover -------------------------------------------------------------
async function showCover(g) {
  const my = token;
  const img = $('#dCoverImg');
  const own = media.coverRec(g.id);
  img.src = own?.ph || g.ph || '';
  const u = await images.getUrl('cover', g);
  if (my !== token || current?.id !== g.id) return;
  if (u) img.src = u; else { img.referrerPolicy = 'no-referrer'; img.src = g.coverUrl; }
  const input = el('input', { type: 'file', accept: 'image/*', hidden: true });
  input.addEventListener('change', async () => {
    const f = input.files[0]; input.value = '';
    if (!f) return;
    try {
      await media.setCover(g.id, f);
      toast('Cover changed. Large images are shrunk to fit.');
    } catch (e) { toast(e.message || 'Could not read that image. HEIC photos may need converting to JPEG first.', 5000); }
  });
  if (isSimple()) { $('#coverTools').replaceChildren(); return; }
  fill($('#coverTools'),
    el('button', { class: 'btn ghost', type: 'button', text: own ? 'Change cover' : 'Change cover image', onclick: () => input.click() }),
    own ? el('button', { class: 'btn ghost', type: 'button', text: 'Use original', onclick: async () => { const undo = await media.resetCover(g.id); toast('Original cover restored', 7000, { label: 'Undo', fn: undo }); } }) : null,
    input);
}

// ---- drop, paste ---------------------------------------------------------------
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
// Two places accept a dropped file: the cover (replaces the box cover) and the Photos tab (adds photos).
// Everywhere else on the page refuses it, so a slip of the hand does not add anything.
const overCover = (e) => !!e.target.closest?.('#dCover');
const photoPanel = () => { const p = $('#panel-photos'); return p && !p.hidden ? p : null; };
const overPhotos = (e) => { const p = photoPanel(); return !!p && p.contains(e.target); };
const clearDrop = () => { $('#dCover').classList.remove('drop-target'); document.querySelectorAll('.d-panel.drop-on').forEach((p) => p.classList.remove('drop-on')); };
root.addEventListener('dragover', (e) => {
  if (!hasFiles(e) || isSimple()) return;
  e.preventDefault();
  const onCover = overCover(e), onPhotos = !onCover && overPhotos(e);
  e.dataTransfer.dropEffect = onCover || onPhotos ? 'copy' : 'none';
  $('#dCover').classList.toggle('drop-target', onCover);
  const p = photoPanel();
  if (p) { p.dataset.drop = `Drop photos to add them to ${current?.title || 'this game'}`; p.classList.toggle('drop-on', onPhotos); }
});
root.addEventListener('dragleave', (e) => { if (hasFiles(e) && !root.contains(e.relatedTarget)) clearDrop(); });
root.addEventListener('drop', async (e) => {
  if (!hasFiles(e) || isSimple()) return;
  e.preventDefault();
  const onCover = overCover(e), onPhotos = !onCover && overPhotos(e);
  const files = [...e.dataTransfer.files];
  clearDrop();
  if (onPhotos) { addFiles(files); return; }
  if (!onCover) return;
  const f = files.find((x) => x.type.startsWith('image/'));
  if (!f || !current) { toast('Drop an image file to use it as the cover.'); return; }
  try {
    await media.setCover(current.id, f);
    toast(files.length > 1 ? 'Cover changed, using the first image.' : 'Cover changed. Large images are shrunk to fit.');
  } catch (err) { toast(err.message || 'Could not read that image.', 5000); }
});
// a file dropped on the shelf itself would make the browser open it; explain instead
window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); if (isSimple()) e.dataTransfer.dropEffect = 'none'; } });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e) || (open && !isSimple())) return;
  e.preventDefault();
  toast(isSimple() ? 'The shelf is view only. Tap the lock at the top to allow editing.' : 'Open a game and its Photos tab first, then drop photos there.');
});
window.addEventListener('paste', (e) => {
  if (!open || isSimple() || e.target.matches?.('input[type="text"], input[type="url"], textarea')) return;
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) { e.preventDefault(); addFiles(files); }
});

function buildBody(g, c) {
  const body = $('#dBody');
  body.replaceChildren();
  const df = c.distinctive_features?.summary;
  const rv = c.replay_variety || {};
  const ld = c.language_dependence || {};
  const facts = [];
  if (df) facts.push(['What makes it different', df]);
  if (rv.drivers?.length) {
    facts.push(['What changes between plays', rv.drivers.join(', ') + (rv.campaign_spoiler_sensitive ? '. Campaign game, so replays reveal story spoilers.' : '.')]);
  }
  if (ld.level) facts.push(['Language needed', `${ld.level[0].toUpperCase()}${ld.level.slice(1)}. ${ld.description || ''}`.trim()]);
  if (g.year) facts.push(['Published', String(g.year)]);
  facts.push(['Played as', [...g.types, ...(g.franchise ? [`Part of ${g.franchise}`] : [])].join(', ')]);
  const overview = [], how = [], similar = [];
  overview.push(el('section', { class: 'd-section' }, el('div', { class: 'd-cols' },
    facts.map(([k, v]) => el('div', { class: 'd-fact' }, el('b', { text: k }), el('span', { text: v }))))));

  // solo
  const solo = c.solo || {};
  if (solo.soloable === true && solo.modes?.length) {
    overview.push(section('Playing alone',
      el('div', { class: 'list' }, solo.modes.map((m) => {
        const extra = [MODE_LABEL[m.type] || m.type, m.requires_expansion ? 'needs an expansion' : null, m.requires_app ? 'needs an app' : null].filter(Boolean).join(', ');
        const req = (m.requirements || []).join(' ');
        const inner = [el('b', { text: m.name }), el('small', { text: [extra, req].filter(Boolean).join('. ') })];
        return m.bgg_url ? link(m.bgg_url, ...inner) : el('div', { class: 'item' }, inner);
      })),
      solo.notes ? el('p', { class: 'quiet', style: 'margin-top:10px', text: solo.notes }) : null));
  } else if (g.players[0] > 1) {
    overview.push(section('Playing alone', el('p', { class: 'quiet', text: 'No solo option is confirmed yet. That means it has not been found, not that it cannot be done.' })));
  }

  // learn to play
  const rr = (c.rules_refreshers?.videos || []);
  const quick = rr.find((v) => ['concise_rules_tutorial', 'rules_refresher', 'brief_overview'].includes(v.type));
  const full = rr.find((v) => v.type === 'full_tutorial_alternative' && v.preferred_channel) || rr.find((v) => v.type === 'full_tutorial_alternative');
  const res = [...(c.rules_and_aids?.resources || [])];
  const seen = new Set();
  const resList = res.sort((a, b) => RES_ORDER.indexOf(a.type) - RES_ORDER.indexOf(b.type) || (a.authority === 'publisher_or_designer' ? -1 : 1)).filter((r) => {
    if (seen.has(r.url)) return false; seen.add(r.url); return true;
  }).slice(0, 6);
  const mistakes = c.rules_help?.common_mistakes || [];
  const learn = [];
  const btns = [];
  if (quick) btns.push(el('a', { class: 'btn accent', href: quick.url, target: '_blank', rel: 'noopener noreferrer', text: 'Quick rules refresher' }));
  if (full) btns.push(el('a', { class: quick ? 'btn ghost' : 'btn accent', href: full.url, target: '_blank', rel: 'noopener noreferrer', text: 'Full tutorial video' }));
  if (btns.length) learn.push(el('div', { class: 'btns', style: 'margin-bottom:14px' }, btns));
  if (resList.length) learn.push(el('div', { class: 'list' }, resList.map((r) => link(r.url, el('b', { text: r.title }), el('small', { text: `${RES_LABEL[r.type] || r.type}, ${host(r.url)}` })))));
  if (mistakes.length) {
    learn.push(el('p', { style: 'margin:18px 0 8px', text: 'Rules people often get wrong' }));
    learn.push(el('div', { class: 'list' }, mistakes.map((m) => link(m.source_url, el('b', { text: m.mistake }), el('small', { text: m.correction })))));
  }
  const ed = c.edition_and_expansion_compatibility?.edition_checks || [];
  if (ed.length) learn.push(el('p', { class: 'quiet', style: 'margin-top:14px', text: `Your edition and expansions are not recorded, so check these against your copy. ${ed[0]}` }));
  learn.push(el('div', { id: 'howVideos' }));                   // filled by renderHowVideos once the page is up
  how.push(section('Learn to play', learn));
  how.push(filesSection(g, { helper: !!deps?.lookupOn?.(), simple: isSimple() }));   // My files, below Learn to play (1.57.1)

  // similar (1.53.0): "Plays like" computed from BGG data on your current shelf, "Same feel" from the researched picks
  similar.push(...similarNodes(g, c.similar_games_owned || []));

  overview.push(el('div', { class: 'btns bgg-row' }, el('a', { class: 'btn ghost', href: `https://boardgamegeek.com/boardgame/${g.bgg}`, target: '_blank', rel: 'noopener noreferrer', text: 'Open on BoardGameGeek' })));
  // what comes from BGG and what does not (1.46.2): BGG's data is shown as it is; the notes are the shelf's own research
  overview.push(el('p', { class: 'd-source' }, 'Name, year, players, play time, weight, categories, mechanisms and the description come from BoardGameGeek. The notes on this page (what makes it different, replay variety, language, playing alone, rules help, similar games) are Hidden Shelf\u2019s own research, not BoardGameGeek\u2019s.'));

  overview.push(deleteRow(g));
  currentFull = c;
  paintTitle(g, c);                                               // the full data can tell "via app" (1.57.9)
  mountTabs([
    { id: 'overview', label: 'Overview', nodes: overview },
    { id: 'how', label: 'How to play', nodes: how },
    { id: 'videos', label: 'Videos', nodes: [videosSection(g)], count: true },     // before Photos (1.49.6)
    { id: 'apps', label: 'Apps', nodes: appsNodes(g), count: true },        // 1.50.0; before Photos (1.51.1)
    { id: 'photos', label: 'Photos', nodes: [photosSection(g)], count: true },
    { id: 'similar', label: 'Similar', nodes: similar },
  ]);
  renderPhotos(g);
  renderVideos(g);
  renderHowVideos(g);
  renderApps(g);
}

// ---- tabs ----------------------------------------------------------------------
// The page body is split into tabs so nothing important sits far down a long scroll.
// The choice carries over from game to game; a tab with nothing in it is not shown.
let activeTab = 'overview';
let tabBar = null;
export function setTab(id, { focus = false } = {}) {
  if (!tabBar) return;
  const btn = tabBar.querySelector(`[data-tab="${id}"]`);
  if (!btn) return;
  activeTab = id;
  for (const b of tabBar.querySelectorAll('[role=tab]')) {
    const on = b === btn;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    $(`#${b.getAttribute('aria-controls')}`).hidden = !on;
  }
  if (focus) btn.focus();
  // keep the tab bar in view when switching from far down the page
  const top = tabBar.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  if (scroller.scrollTop > top) scroller.scrollTop = top;
}
function setTabCount(id, n) {
  const c = tabBar?.querySelector(`[data-tab="${id}"] .n`);
  if (c) c.textContent = n ? String(n) : '';
}
function mountTabs(defs) {
  const body = $('#dBody');
  const shown = defs.filter((d) => d.nodes.length);
  if (!shown.some((d) => d.id === activeTab)) activeTab = shown[0].id;
  tabBar = el('div', { class: 'd-tabs', role: 'tablist', 'aria-label': 'About this game' },
    shown.map((d) => el('button', {
      type: 'button', role: 'tab', id: `tab-${d.id}`, 'data-tab': d.id, 'aria-controls': `panel-${d.id}`, 'aria-selected': 'false', tabindex: '-1',
      onclick: () => setTab(d.id),
    }, el('span', { text: d.label }), d.count ? el('span', { class: 'n' }) : null)));
  tabBar.addEventListener('keydown', (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!k && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const ids = shown.map((d) => d.id);
    const at = ids.indexOf(activeTab);
    setTab(e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[ids.length - 1] : ids[(at + k + ids.length) % ids.length], { focus: true });
  });
  const panels = shown.map((d) => el('div', {
    class: `d-panel${d.nodes.length === 1 && d.nodes[0].classList.contains('d-section') ? ' solo' : ''}`,
    role: 'tabpanel', id: `panel-${d.id}`, 'aria-labelledby': `tab-${d.id}`, hidden: true,
  }, d.nodes));
  body.replaceChildren(tabBar, ...panels);
  setTab(activeTab);
}


// ---- games added by search have no researched profile; these two tabs make do with what is known -------------------
const slugOf = (t) => String(t || 'game').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game';
const bggPage = (g, part = '') => `https://boardgamegeek.com/boardgame/${g.bgg}/${slugOf(g.title)}${part}`;
// a video that teaches the game; "in about 3 minutes" explainers count too (3 Minute Board Games), playthroughs and reviews do not
const HOWTO_TITLE = /how to play|how-to-play|learn to play|rules|tutorial|teach|in (about )?\d+ minutes|explained/i;

/** "Delete this game" (1.49.4): on every game page while editing is allowed. Deletes the game, its status, rating,
 *  plays and notes, and the photos, videos and cover you added, on all your devices; Undo for a few seconds. */
function deleteRow(g) {
  if (isSimple()) return null;
  return el('div', { class: 'btns d-delete' }, el('button', { class: 'btn ghost danger-outline', type: 'button', text: 'Delete this game', onclick: async () => {
    if (!confirm(`Delete ${g.title} for good?\n\nIt goes from your shelf with its status, rating, plays and notes, and the photos, videos and cover you added. This happens on all your devices.`)) return;
    const undoMedia = await media.purgeGame(g.id);
    const undoGame = await status.deleteGame(g.id);
    deps?.onRemoved?.();
    toast(`${g.title} deleted`, 8000, { label: 'Undo', fn: async () => { await undoMedia(); await undoGame(); } });
  } }));
}

/** Newest first by publish date; videos without a date keep their order after the dated ones (1.49.1). */
const byNewest = (a, b) => (Date.parse(b.published) || 0) - (Date.parse(a.published) || 0);

/** Is this video on the How to play tab: your choice if you made one (1.48.0), otherwise by its title. */
function isHowTo(g, v) {
  const c = media.howtoChoice(g.id, ytId(v.url) || v.url);
  return c !== undefined ? c : HOWTO_TITLE.test(v.title || '');
}
/** A small switch under a video: on the How to play tab or not. YouTube videos, editing mode only. */
function howToToggle(g, v) {
  const id = ytId(v.url);
  if (!id || isSimple()) return null;
  const on = isHowTo(g, v);
  return el('button', { type: 'button', class: 'howto-tog', 'aria-pressed': String(on), 'data-tip': on ? 'Shown on the How to play tab. Tap to keep it on the Videos tab only' : 'Tap to show it on the How to play tab too',
    onclick: async () => { try { await media.setHowto(g.id, id, !on); toast(on ? 'Now on the Videos tab only' : 'Now also on the How to play tab', 2500); } catch (e) { toast(e.message); } } },
  on ? '✓ In How to play' : '+ How to play');
}
/** Every how-to video of the open game (built in and found or added by you, not hidden or removed), for the How to play tab (1.47.3). */
function howToVideos(g) {
  const seen = new Set(), out = [];
  for (const v of currentFull?.videos || []) {
    const id = ytId(v.url);
    if (!isHowTo(g, v) || media.isHidden(g.id, `v:${id || v.url}`) || seen.has(id || v.url)) continue;
    seen.add(id || v.url); out.push(v);
  }
  for (const r of media.videos(g.id)) {
    const v = { url: r.url, title: r.title, channel: r.channel, type: '', preferred_channel: false, published: r.published };
    if (!isHowTo(g, v) || seen.has(r.id)) continue;
    seen.add(r.id); out.push(v);
  }
  return out.sort(byNewest);
}
/** The how-to videos on the How to play tab: all of them, no limit; kept in step when videos are added or removed. */
/** Ask the helper once for the lengths of this game's videos that have none yet (1.58.4); the lists re-draw when they arrive. */
const lenAsked = new Set();
async function fillVideoLengths(g, vids) {
  if (!deps?.lookupOn?.()) return;
  const ids = [...new Set(vids.map((v) => ytId(v.url)).filter((id) => id && !media.videoSecs(id) && !lenAsked.has(id)))];
  if (!ids.length) return;
  ids.forEach((id) => lenAsked.add(id));
  for (let i = 0; i < ids.length; i += 24) {
    try {
      const r = await fetch(`api/ytinfo?ids=${ids.slice(i, i + 24).join(',')}`, { cache: 'no-store' });
      if (!r.ok) return;
      const { videos } = await r.json();
      if (current?.id !== g.id) return;
      await media.noteVideoSecs(g.id, Object.fromEntries(Object.entries(videos || {}).map(([id, x]) => [id, x.secs || 0])));
    } catch { return; }
  }
}

function renderHowVideos(g) {
  const box = $('#howVideos');
  if (!box || !current || current.id !== g.id) return;
  const vids = howToVideos(g);
  fillVideoLengths(g, vids);
  fill(box, vids.length
    ? [el('p', { style: 'margin:18px 0 8px', text: `How-to videos (${vids.length})` }), el('div', { class: 'videos' }, vids.map((v) => el('div', { class: 'vitem' }, videoCard(v), howToToggle(g, v))))]
    : el('p', { class: 'quiet', style: 'margin-top:14px', text: 'No how-to videos yet. On the Videos tab, use Find videos again, paste a YouTube link, or tap "+ How to play" under any video.' }));
}

/** The "How to play" tab for a game with no researched rules help: where to find the rulebook and videos. */
function basicHowTo(g) {
  const nodes = [];
  const btns = [];
  if (g.bgg) {
    btns.push(el('a', { class: 'btn accent', href: bggPage(g, '/files'), target: '_blank', rel: 'noopener noreferrer', text: 'Rulebooks on BoardGameGeek' }));
    btns.push(el('a', { class: 'btn ghost', href: bggPage(g, '/videos'), target: '_blank', rel: 'noopener noreferrer', text: 'Videos on BoardGameGeek' }));
  }
  btns.push(el('a', { class: 'btn ghost', href: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${g.title} how to play`)}`, target: '_blank', rel: 'noopener noreferrer', text: 'How to play on YouTube' }));
  nodes.push(section('Learn to play',
    el('div', { class: 'btns', style: 'margin-bottom:14px' }, btns),
    el('div', { id: 'howVideos' }),
    el('p', { class: 'quiet', style: 'margin-top:10px', text: 'This game has no researched rules help yet, so there is no list of rules people often get wrong. The links go to the rulebook and videos that other players have shared.' })));
  nodes.push(filesSection(g, { helper: !!deps?.lookupOn?.(), simple: isSimple() }));   // My files, below Learn to play (1.57.1)
  return nodes;
}

// ---- similar games (1.53.0) ---------------------------------------------------------------------------------
// "Plays like": every owned game on the shelf scored against this one from what BoardGameGeek lists. Mechanisms count
// by how rare they are on your shelf (a shared rare one says more than a shared common one); mechanisms that set a
// game's feel count extra and near-universal ones very little. Type, weight, player counts and length add a little;
// a big weight gap or co-op against competitive takes some away. A researched pick that also shares real mechanics
// gets a bonus. "Same feel": the researched picks not already listed, with both halves of their comparison.
const SIM_GENERIC = new Set(['Dice Rolling', 'Hand Management', 'Variable Player Powers', 'Variable Set-up', 'Solo / Solitaire Game', 'End Game Bonuses',
  'Turn Order: Progressive', 'Turn Order: Claim Action', 'Multi-Use Cards', 'Once-Per-Game Abilities', 'Push Your Luck', 'Modular Board', 'Take That']);
const SIM_CORE = new Set(['Betting and Bluffing', 'Hidden Roles', 'Traitor Game', 'Negotiation', 'Deduction', 'Cooperative Game', 'Deck, Bag, and Pool Building',
  'Worker Placement', 'Trick-taking', 'Roll / Spin and Move', 'Real-Time', 'Legacy Game', 'Narrative Choice / Paragraph', 'Area Majority / Influence',
  'Tile Placement', 'Flicking', 'Stacking and Balancing', 'Physical Removal', 'Communication Limits', 'Team-Based Game', 'Line Drawing', 'Paper-and-Pencil',
  'Auction / Bidding', 'Engine Building', 'Network and Route Building', 'Voting']);
const SIM_SHOWN = 4;
let simIdf = null, simIdfKey = '';
function simWeights(all) {
  const key = `${all.length}:${all[0]?.id || ''}`;
  if (simIdf && simIdfKey === key) return simIdf;
  const df = new Map();
  for (const o of all) for (const m of new Set(o.mechanisms || [])) df.set(m, (df.get(m) || 0) + 1);
  const n = all.length;
  simIdf = (m) => (Math.log((n + 1) / ((df.get(m) || 0) + 1)) + 0.15) * (SIM_GENERIC.has(m) ? 0.25 : SIM_CORE.has(m) ? 1.8 : 1);
  simIdfKey = key;
  return simIdf;
}
const simFacts = (g) => ({ m: g.mechanisms || g.info?.mechanisms || [], t: g.types || g.info?.types || [], w: Number(g.weight || g.info?.weight) || 0,
  p: g.players || g.info?.players || [0, 0], min: g.minutes || g.info?.minutes || [0, 0] });

function similarScores(g, picks) {
  const all = deps?.games?.() || [];
  const idf = simWeights(all);
  const A = simFacts(g);
  if (!A.m.length) return [];
  const am = new Set(A.m), at = new Set(A.t), coopA = am.has('Cooperative Game');
  const rows = [];
  for (const o of all) {
    if (o.id === g.id || status.statusOf(o.id) !== 'owned') continue;
    const B = simFacts(o);
    const bm = new Set(B.m);
    const shared = [...am].filter((x) => bm.has(x));
    if (!shared.length) continue;
    const union = new Set([...am, ...bm]);
    const mech = shared.reduce((s, x) => s + idf(x), 0) / [...union].reduce((s, x) => s + idf(x), 0);
    if (mech < 0.1) continue;
    const bt = new Set(B.t), tu = new Set([...at, ...bt]);
    const types = tu.size ? [...at].filter((x) => bt.has(x)).length / tu.size : 0;
    const dw = A.w && B.w ? Math.abs(A.w - B.w) : null;
    const pOver = A.p[1] && B.p[1] && Math.max(A.p[0], B.p[0]) <= Math.min(A.p[1], B.p[1]);
    const mid = (r) => (r[0] + (r[1] || r[0])) / 2;
    const tLen = mid(A.min) && mid(B.min) ? 1 - Math.min(1, Math.abs(Math.log(mid(A.min) / mid(B.min))) / Math.log(3)) : 0;
    const picked = picks.has(o.id);
    let score = 3 * mech + 0.6 * types + (dw == null ? 0 : (1 - Math.min(1, dw / 1.2)) - (dw > 1.5 ? 0.6 : 0)) + (pOver ? 0.35 : 0) + 0.35 * tLen;
    if (coopA !== bm.has('Cooperative Game')) score -= 0.6;
    if (picked && mech >= 0.06) score += 1;
    rows.push({ o, score, shared: shared.sort((x, y) => idf(y) - idf(x)), dw, picked, wA: A.w, wB: B.w });
  }
  return rows.sort((a, b) => b.score - a.score);
}

/** One similar game (1.53.1): box cover, name, one short line; the details are the tooltip. */
function simCard(o, line, tip) {
  const img = el('img', { alt: '', loading: 'lazy', src: media.coverRec(o.id)?.ph || o.ph || '' });
  images.getUrl('cover', o).then((u) => { if (u) img.src = u; else if (o.coverUrl) { img.referrerPolicy = 'no-referrer'; img.src = o.coverUrl; } }).catch(() => {});
  return el('button', { class: 'item simcard', type: 'button', title: tip, onclick: () => deps.jump(o.id) },
    el('span', { class: 'simbox' }, img), el('b', { text: o.title }), el('small', { text: line }));
}

function similarNodes(g, researched) {
  // a game added without BGG details (a collection CSV import where "Get covers and details" was skipped) has no
  // mechanisms to compare: offer to fetch them here (1.53.2)
  if (!simFacts(g).m.length && status.isPlaceholder(g.id) && g.bgg && !isSimple() && deps?.lookupOn?.() && deps.getDetails) {
    const btn = el('button', { class: 'btn accent', type: 'button', text: 'Get details from BoardGameGeek' });
    const msg = el('p', { class: 'form-msg', role: 'alert' });
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = 'Getting details…'; msg.textContent = '';
      try { await deps.getDetails(g.id); toast('Details added'); deps.jump(g.id); }
      catch (err) { msg.textContent = err.message || 'Could not reach BoardGameGeek. Please try again.'; btn.disabled = false; btn.textContent = 'Get details from BoardGameGeek'; }
    };
    return [el('section', { class: 'd-section' }, el('h3', { text: 'Similar games' }),
      el('p', { class: 'quiet', text: 'This game has no mechanisms or weight from BoardGameGeek yet, so it cannot be compared with your other games.' }),
      el('div', { class: 'btns', style: 'margin-top:12px' }, btn), msg)];
  }
  const picks = new Set(researched.map((s) => s.game_id));
  const top = similarScores(g, picks).slice(0, SIM_SHOWN);
  const out = [];
  const head = (text, tip) => el('h3', { title: tip, text });
  if (top.length) {
    out.push(el('section', { class: 'd-section' }, head('Plays like', 'The closest games you own, by the mechanisms, weight, players and length BoardGameGeek lists'),
      el('div', { class: 'similar simgrid' }, top.map(({ o, shared, wA, wB }) => {
        const pl = o.players?.[1] ? `${o.players[0] === o.players[1] ? o.players[0] : `${o.players[0]}–${o.players[1]}`} players` : '';
        const tip = [`Both: ${shared.join(', ')}`, wA && wB ? `Weight ${wA.toFixed(1)} vs ${wB.toFixed(1)}` : '', pl].filter(Boolean).join('\n');
        return simCard(o, shared.slice(0, 2).join(' · '), tip);
      }))));
  }
  const shownIds = new Set(top.map((r) => r.o.id));
  const feel = researched.map((s) => ({ s, other: deps.byId(s.game_id) }))
    .filter((x) => x.other && status.statusOf(x.other.id) === 'owned' && !shownIds.has(x.other.id));
  if (feel.length) {
    out.push(el('section', { class: 'd-section' }, head('Same feel', 'Hidden Shelf’s own picks for games that feel alike, even where BoardGameGeek lists different mechanisms'),
      el('div', { class: 'similar simgrid' }, feel.map(({ s, other }) => {
        const why = s.similarity ? s.similarity[0].toUpperCase() + s.similarity.slice(1) : '';
        const tip = [s.difference?.this_game ? `${g.title}: ${s.difference.this_game}` : '', s.difference?.other_game ? `${other.title}: ${s.difference.other_game}` : ''].filter(Boolean).join('\n\n');
        return simCard(other, why, tip);
      }))));
  }
  return out;
}

/** Page for a game that only exists as a placeholder: your photos and videos, links, and removal. */
function buildStub(g) {
  const body = $('#dBody');
  currentFull = { videos: [] };
  const bggUrl = g.bgg ? `https://boardgamegeek.com/boardgame/${g.bgg}` : `https://boardgamegeek.com/geeksearch.php?action=search&objecttype=boardgame&q=${encodeURIComponent(g.title)}`;
  const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(g.title + ' how to play')}`;
  const i = g.info;
  const facts = i ? [
    i.year ? ['Published', String(i.year) + (i.designers?.length ? `, designed by ${i.designers.join(', ')}` : '')] : null,
    i.minage ? ['Age', `${i.minage}+`] : null,
    i.categories?.length ? ['Theme', i.categories.join(', ')] : null,
    i.mechanisms?.length ? ['How it plays', i.mechanisms.join(', ')] : null,
    i.types?.length ? ['Played as', i.types.join(', ')] : null,
    i.publishers?.length ? ['Publisher', i.publishers.join(', ')] : null,
  ].filter(Boolean) : [];
  mountTabs([
    {
      id: 'overview', label: 'Overview', nodes: [
        ...(facts.length ? [el('section', { class: 'd-section' }, el('div', { class: 'd-cols' },
          facts.map(([k, v]) => el('div', { class: 'd-fact' }, el('b', { text: k }), el('span', { text: v })))))] : []),
        section(i ? 'Details from BoardGameGeek' : 'Not in the game data yet',
          el('p', { class: 'quiet', text: isSimple()
            ? 'This game has no researched profile yet. Rules help, solo notes and videos arrive when it is added to the game data.'
            : i
            ? 'Rules help, solo notes and common mistakes arrive when the game is added to the game data. Until then you can add your own photos and YouTube links, and change the cover.'
            : 'This game has no profile, rules help or videos yet. They arrive the next time the game data is rebuilt. Until then you can add your own photos and YouTube links, and change the cover.' }),
          el('div', { class: 'btns bgg-row', style: 'margin-top:14px' },
            el('a', { class: 'btn ghost', href: bggUrl, target: '_blank', rel: 'noopener noreferrer', text: g.bgg ? 'Open on BoardGameGeek' : 'Find on BoardGameGeek' }),
            el('a', { class: 'btn ghost', href: ytUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Find how-to-play videos' }))),
        deleteRow(g)],
    },
    { id: 'how', label: 'How to play', nodes: basicHowTo(g) },
    { id: 'videos', label: 'Videos', nodes: [videosSection(g)], count: true },     // before Photos (1.49.6)
    { id: 'apps', label: 'Apps', nodes: appsNodes(g), count: true },        // 1.50.0; before Photos (1.51.1)
    { id: 'photos', label: 'Photos', nodes: [photosSection(g)], count: true },
    { id: 'similar', label: 'Similar', nodes: similarNodes(g, []) },
  ]);
  renderPhotos(g);
  renderVideos(g);
  renderHowVideos(g);
  renderApps(g);
}

export function isOpen() { return open; }
export const currentId = () => current?.id;

export async function show(g, d) {
  deps = d; current = g;
  const my = ++token;
  currentFull = null;
  const own = media.coverRec(g.id);
  const c1 = own?.c1 || g.c1 || '#e9b44c', c2 = own?.c2 || g.c2 || '#7b6cf0';
  root.style.setProperty('--glow1', c1);
  root.style.setProperty('--glow2', c2);
  $('#detailGlow').style.background = `radial-gradient(70% 55% at 22% 8%, color-mix(in srgb, ${c1} 38%, transparent), transparent 70%), radial-gradient(60% 50% at 88% 0%, color-mix(in srgb, ${c2} 30%, transparent), transparent 70%)`;
  paintTitle(g);
  paintCopyStamp(g);                                            // genuine / bootleg / print-and-play stamp (1.59.0)
  $('#dDesc').textContent = g.desc;
  const meta = $('#dMeta');
  const bits = [
    g.year ? fact('calendar', String(g.year), { tip: 'Published' }) : null,
    g.players[1] > 0 ? fact('players', playersNum(g.players), { lab: playersNoun(g.players), tip: 'Players' }) : null,
    g.minutes[1] > 0 ? fact('clock', `${fmtRange(g.minutes[0], g.minutes[1])} min`, { tip: 'Play time' }) : null,
    g.weight > 0 ? fact('', '', { tip: `Weight: ${weightWord(g.weight)}`, extra: gauge(g.weight), lab: weightWord(g.weight) }) : null,
  ].filter(Boolean);                                            // Playable solo is the ribbon on the title since 1.57.5
  fill(meta, bits.length ? bits : el('span', { class: 'm', text: 'No game details yet' }));
  const cur = status.statusOf(g.id);
  $('#dCover').classList.toggle('gone', cur === 'sold' || cur === 'given_away');
  $('#dCoverImg').alt = `${g.title} box`;
  $('#cardBackTitle').textContent = g.title;
  showCover(g);
  statusBlock(g);
  $('#dBody').replaceChildren(el('p', { class: 'quiet', text: 'Loading details…' }));
  scroller.scrollTop = 0;
  if (g.wishOnly) { buildStub(g); return; }       // a wish game added in the app: no researched profile yet
  try {
    const { byId } = await loadCollection();
    if (my !== token) return;
    const c = byId.get(g.id);
    if (c) buildBody(g, c);
  } catch (e) {
    if (my === token) $('#dBody').replaceChildren(el('p', { class: 'quiet', text: e.message || 'Could not load details.' }));
  }
}

// ---- the page flip ----------------------------------------------------------------
// The whole game page lands on the screen like a card: it starts face down (its back shows the title) at the place
// of the game that was clicked (a cover, a wall tile, a spine), as small as that game, then grows and turns over on
// its way to the middle with a flash of light as the front arrives, and finally rattles for a second and a half as if
// it had been dropped on a table. `src` is the clicked element; without one the page starts just below the middle.
const FLIP_MS = 1100, SHAKE_MS = 1500;
function pageFlip(src) {
  const card = $('#cardFlip'), flash = $('#cardFlash');
  card.getAnimations().forEach((a) => a.cancel());
  card.classList.remove('flipping');
  flash.getAnimations().forEach((a) => a.cancel());
  if (!fxOn()) return;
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
  setTimeout(shineSweep, FLIP_MS + 150, token);
  const run = card.animate(frames, { duration: total, easing: 'linear', fill: 'none' });
  const done = () => card.classList.remove('flipping');
  run.addEventListener('finish', done); run.addEventListener('cancel', done);
  flash.animate([{ opacity: 0 }, { opacity: 0, offset: f * 0.9 }, { opacity: 0.4, offset: f + 0.015 }, { opacity: 0 }], { duration: total * 0.4, easing: 'ease-out' });
}

// ---- the cover catches the light ----------------------------------------------------
// With a mouse the cover tilts toward the pointer and a rainbow sheen follows it. Everywhere (phones too) a
// single glint sweeps across it when the page lands.
const art = $('#dCoverArt'), shine = $('#dCoverShine');
function shineSweep(t) {
  if (!open || t !== token || !fxOn()) return;
  shine.animate([{ opacity: 0, backgroundPosition: '0 0, 130% 0' }, { opacity: 1, offset: 0.25 }, { opacity: 0, backgroundPosition: '0 0, -30% 0' }], { duration: 1100, easing: 'ease-in-out' });
}
art.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || !fxOn() || $('#cardFlip').classList.contains('flipping')) return;
  const r = art.getBoundingClientRect(), px = clampN((e.clientX - r.left) / r.width), py = clampN((e.clientY - r.top) / r.height);
  art.classList.add('tilting');
  art.style.setProperty('--ty', `${((px - 0.5) * 18).toFixed(2)}deg`);
  art.style.setProperty('--tx', `${(-(py - 0.5) * 14).toFixed(2)}deg`);
  art.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
  art.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
});
art.addEventListener('pointerleave', () => { art.classList.remove('tilting'); art.style.removeProperty('--ty'); art.style.removeProperty('--tx'); });
const clampN = (v) => Math.max(0, Math.min(1, v));

// ---- a spine that is open ------------------------------------------------------------
// The page opens from the game's place (see pageFlip). A spine is hidden from its cube while its page is up, as if
// the page were the spine itself, and comes back as the page is wiped away again.
let pulled = null;
function restorePulled() { if (pulled) { pulled.style.visibility = ''; pulled = null; } }

// ---- vanishing ---------------------------------------------------------------------
// On the way out the page does not turn over any more. A soft band of warm light sweeps across it from left to right, like
// the wipe at the end of a scene: the page is cut away behind the band (fx.js lightSweep), a small glow lingers where the band
// leaves, and the dimmed shelf clears. About 1 s, with gold star dust lifting off the part the band has passed and fading over another second. A spine that was pulled out of its cube comes back as the band passes.
const VANISH_MS = 1000;
const DIM = 'rgba(10, 8, 16, 0.84)';                  // same as .detail.vanishing in the CSS
function pageVanish(done) {
  const card = $('#cardFlip');
  card.getAnimations().forEach((a) => a.cancel());
  $('#cardFlash').getAnimations().forEach((a) => a.cancel());
  card.classList.remove('flipping');
  root.classList.add('vanishing');                     // a plain dim instead of the blurred backdrop, which is costly while things move
  const fx = lightSweep(card, { ms: VANISH_MS });
  const run = root.animate([{ backgroundColor: DIM }, { backgroundColor: DIM, offset: 0.25 }, { backgroundColor: 'rgba(10, 8, 16, 0)' }], { duration: VANISH_MS, fill: 'forwards' });
  const was = pulled;
  setTimeout(() => { if (pulled === was) restorePulled(); }, VANISH_MS * 0.5);       // not if another box was pulled out meanwhile
  run.addEventListener('finish', () => {
    root.getAnimations().forEach((a) => a.cancel());
    card.getAnimations().forEach((a) => a.cancel());
    root.classList.remove('vanishing');
    if (!open) done();                     // someone opened another game in the meantime: leave the page up
    fx.clear();
  });
}

export function openDetail(g, d, focusCard) {
  if (open) { show(g, d); entrance(250); return; }
  open = true;
  history.pushState({ detail: g.id }, '');
  const reveal = () => { root.hidden = false; app.inert = true; show(g, d); $('#detailClose').focus({ preventScroll: true }); entrance(fxOn() ? 1500 : 450); };
  root.getAnimations().forEach((a) => a.cancel());
  $('#cardFlip').getAnimations().forEach((a) => a.cancel());          // a page that was still crumbling comes back whole
  unsweep($('#cardFlip'), true);
  root.classList.remove('vanishing');
  restorePulled();
  if (fxOn()) {
    const src = focusCard?.getBoundingClientRect ? focusCard : null;
    if (src?.classList?.contains('spine')) { src.style.visibility = 'hidden'; pulled = src; }
    reveal(); pageFlip(src); sfx('open');
    return;
  }
  sfx('tick');
  if (document.startViewTransition && !REDUCED.matches && focusCard && !focusCard.classList.contains('spine')) {
    focusCard.style.viewTransitionName = 'gamecover';
    const vt = document.startViewTransition(() => {
      focusCard.style.viewTransitionName = '';
      reveal();
      $('#dCover').style.viewTransitionName = 'gamecover';
    });
    vt.finished.finally(() => { $('#dCover').style.viewTransitionName = ''; });
  } else reveal();
}

export function closeDetail({ fromPop = false, focusCard } = {}) {
  if (!open) return;
  open = false; token++;
  if (!fromPop && history.state?.detail) history.back();
  if (root.hidden) { restorePulled(); deps?.onClosed?.(); return; }
  const hide = () => { root.hidden = true; app.inert = false; restorePulled(); };
  const card = focusCard?.();
  if (fxOn() && focusCard) {
    pageVanish(() => { hide(); deps?.onClosed?.(); });
    sfx('close');
    return;
  }
  if (document.startViewTransition && !REDUCED.matches && card && !card.classList?.contains('spine')) {
    $('#dCover').style.viewTransitionName = 'gamecover';
    const vt = document.startViewTransition(() => {
      $('#dCover').style.viewTransitionName = '';
      hide();
      card.style.viewTransitionName = 'gamecover';
    });
    vt.finished.finally(() => { card.style.viewTransitionName = ''; });
  } else hide();
  deps?.onClosed?.();
}

$('#detailClose').addEventListener('click', () => closeDetail({ focusCard: deps?.focusCard }));
// a click on the dimmed area around the card closes it (a press that starts inside the card and ends outside does not)
let pressedOutside = false;
root.addEventListener('pointerdown', (e) => { pressedOutside = e.target === root; });
root.addEventListener('click', (e) => { if (e.target === root && pressedOutside) closeDetail({ focusCard: deps?.focusCard }); pressedOutside = false; });
window.addEventListener('keydown', (e) => {
  if (open && e.key === 'Escape') { e.preventDefault(); closeDetail({ focusCard: deps?.focusCard }); }
});
// swipe the card down to close it (touch screens): only when it is scrolled to the top and the move is mostly vertical
{
  const card = $('#detailCard');
  let sx = 0, sy = 0, dy = 0, live = false, decided = false;
  const reset = () => { card.style.transition = 'transform 220ms cubic-bezier(.2,.8,.2,1)'; card.style.transform = ''; setTimeout(() => { card.style.transition = ''; }, 240); };
  card.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target.closest('input, textarea, select, .d-tabs, iframe')) { live = false; return; }
    live = scroller.scrollTop <= 0; decided = false; dy = 0;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: true });
  card.addEventListener('touchmove', (e) => {
    if (!live) return;
    const t = e.touches[0];
    const mx = t.clientX - sx; dy = t.clientY - sy;
    if (!decided) {
      if (Math.abs(dy) < 8 && Math.abs(mx) < 8) return;
      decided = true;
      if (dy <= 0 || Math.abs(mx) > Math.abs(dy) * 0.8 || scroller.scrollTop > 0) { live = false; return; }     // a scroll, a sideways swipe or a swipe up
    }
    e.preventDefault();
    card.style.transition = 'none';
    card.style.transform = `translateY(${Math.max(0, dy) * 0.92}px)`;
  }, { passive: false });
  const end = () => {
    if (!live || !decided) { live = false; return; }
    live = false;
    if (dy > 120) {
      card.style.transition = 'transform 180ms ease-in'; card.style.transform = 'translateY(105%)';
      setTimeout(() => { closeDetail({}); card.style.transition = ''; card.style.transform = ''; }, 170);
    } else reset();
  };
  card.addEventListener('touchend', end);
  card.addEventListener('touchcancel', end);
}
window.addEventListener('popstate', () => { if (open) closeDetail({ fromPop: true, focusCard: deps?.focusCard }); });

// the lock sits behind the open card, so this only matters if the mode changes some other way
onMode(() => { if (open && current && deps) show(current, deps); });
