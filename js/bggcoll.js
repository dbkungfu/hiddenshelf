// "Add from a BoardGameGeek collection": read someone's BGG collection, show what would be added, add the ticked games.
// From a file (reading by username was removed in 1.49.2: no BGG API):
//   - a file from BoardGameGeek: the CSV ("Download board games: all", you must be logged in) or the saved page (Ctrl+S).
import { $, el } from './util.js';

export const PAGE_SIZE = 300;

// ---------------------------------------------------------------------------
// reading: CSV and HTML, both end up as the same items
// ---------------------------------------------------------------------------
/** Split CSV text into rows of cells (quotes, commas and line breaks inside quotes handled). */
function csvRows(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((x) => x !== '')) rows.push(row); }
  return rows;
}
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const flag = (v) => v === '1' || v === 1 || v === true;

/** BoardGameGeek's CSV export -> items. */
export function parseCsv(text) {
  const rows = csvRows(text);
  if (rows.length < 2) throw new Error('This file is empty.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n) => head.indexOf(n);
  if (col('objectid') < 0 || col('objectname') < 0) throw new Error('This does not look like a BoardGameGeek collection file (no objectid and objectname columns).');
  const get = (r, n) => (col(n) < 0 ? '' : (r[col(n)] ?? '').trim());
  return rows.slice(1).map((r) => {
    const players = [num(get(r, 'minplayers')), num(get(r, 'maxplayers'))];
    const mins = [num(get(r, 'minplaytime')) || num(get(r, 'playingtime')), num(get(r, 'maxplaytime')) || num(get(r, 'playingtime'))];
    return {
      id: get(r, 'objectid'), title: get(r, 'objectname'), year: num(get(r, 'yearpublished')) || null,
      players: players[1] ? players : null, minutes: mins[1] ? mins : null, weight: num(get(r, 'avgweight')) || null,
      rating: num(get(r, 'rating')), plays: parseInt(get(r, 'numplays'), 10) || 0, expansion: get(r, 'itemtype') === 'expansion',
      flags: { own: flag(get(r, 'own')), prevowned: flag(get(r, 'prevowned')), fortrade: flag(get(r, 'fortrade')), want: flag(get(r, 'want')),
        wanttobuy: flag(get(r, 'wanttobuy')), wanttoplay: flag(get(r, 'wanttoplay')), preordered: flag(get(r, 'preordered')), wishlist: flag(get(r, 'wishlist')) },
    };
  }).filter((it) => it.id && it.title);
}

/** One page of a BoardGameGeek collection page (live or saved) -> { items, total }. */
export function parseHtml(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  const rows = [...doc.querySelectorAll('tr[id^="row_"]')];
  const items = [];
  for (const tr of rows) {
    const a = tr.querySelector('a.primary');
    const m = /\/(boardgame|boardgameexpansion)\/(\d+)/.exec(a?.getAttribute('href') || '');
    if (!a || !m) continue;
    const names = [...tr.querySelectorAll('td.collection_status div[class]')].map((d) => d.className.trim().split(/\s+/)[0]);
    const f = (k) => names.includes(k);
    items.push({
      id: m[2], title: a.textContent.trim(), year: Number(/\((\d{3,4})\)/.exec(tr.querySelector('.collection_objectname .smallerfont')?.textContent || '')?.[1]) || null,
      players: null, minutes: null, weight: null,
      rating: num(tr.querySelector('.ratingtext')?.textContent), plays: parseInt(/(\d+)/.exec(tr.querySelector('td.collection_plays')?.textContent || '')?.[1] || '0', 10) || 0,
      expansion: m[1] === 'boardgameexpansion',
      flags: { own: f('owned'), prevowned: f('prevowned'), fortrade: f('fortrade'), want: f('want'), wanttobuy: f('wanttobuy'), wanttoplay: f('wanttoplay'), preordered: f('preordered'), wishlist: f('wishlist') },
    });
  }
  const pager = /(\d+)\s+to\s+(\d+)\s+of\s+(\d+)/.exec(doc.querySelector('.geekpages')?.textContent || '');
  return { items, total: pager ? Number(pager[3]) : items.length };
}

// ---------------------------------------------------------------------------
// the rules (set by the user)
// ---------------------------------------------------------------------------
/** BoardGameGeek rates 1 to 10; the shelf 1 to 5: 1-2 = 1 star, 3-4 = 2, 5-6 = 3, 7-8 = 4, 9-10 = 5. No rating = 0. */
export const starsFrom = (r) => (r > 0 ? Math.min(5, Math.max(1, Math.ceil(r / 2))) : 0);

/**
 * Where a game goes. Owned (also For Trade, Want in Trade, Preordered) beats Prev. Owned (goes on the Cull list as an
 * owned game), which beats Wish (Want to Play, Want to Buy, Wishlist). A game with none of these (only rated or played) is skipped.
 */
export function placeOf(fl) {
  if (fl.own || fl.fortrade || fl.want || fl.preordered) return { status: 'owned', cull: false, label: 'Owned' };
  if (fl.prevowned) return { status: 'owned', cull: true, label: 'Cull' };
  if (fl.wanttoplay || fl.wanttobuy || fl.wishlist) return { status: 'wish', cull: false, label: 'Wish' };
  return null;
}

/** The record to save for a game that is not on the shelf yet. */
export function toNewGame(it, place) {
  const info = {};
  if (it.year) info.year = it.year;
  if (it.players) info.players = it.players;
  if (it.minutes) info.minutes = it.minutes;
  if (it.weight) info.weight = Math.round(it.weight * 100) / 100;
  return { title: it.title, bgg: it.id, info: Object.keys(info).length ? info : null, status: place.status, cull: place.cull, rating: starsFrom(it.rating), plays: it.plays };
}

// ---------------------------------------------------------------------------
// the window
// ---------------------------------------------------------------------------
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

/**
 * deps: { lookupOn: async () => bool, apiGetText: async (path) => string, find: (bggId) => game | undefined,
 *         ratingOf, playsOf, addGames, fillBlanks, afterAdd: (ids, text) => void, enrich: async (ids, progress, stopped) => number }
 */
/** Read a collection file from BoardGameGeek (the CSV, or a saved collection page) into { items, truncated }. */
export async function readCollectionFile(file) {
  const text = await file.text();
  if (/\.csv$/i.test(file.name) || /^\ufeff?objectname,objectid/i.test(text.slice(0, 80))) return { items: parseCsv(text), truncated: false };
  const { items, total } = parseHtml(text);
  if (!items.length) throw new Error('No games found in this file. Choose the CSV from BoardGameGeek, or a saved collection page.');
  return { items, truncated: total > items.length, savedPage: true };
}

/** Show what a collection file would add and add the ticked games (1.49.2: the file is chosen on the Add a game page). */
export function openBggCollection(deps, coll) {
  const dlg = $('#bggColl'), body = $('#bggCollBody');
  let stop = false;
  dlg.addEventListener('close', () => { stop = true; }, { once: true });

  const msg = el('p', { class: 'form-msg', role: 'status', 'aria-live': 'polite' });
  const setMsg = (t, err = false) => { msg.textContent = t; msg.classList.toggle('err', err); };

  // Back (1.49.2): the file is chosen on the Add a game page, so going back closes this and reopens that page.
  const step1 = () => { dlg.close(); deps.back?.(); };

  // ---- step 2: look at the list and choose
  function step2({ items, truncated }) {
    const fresh = [], have = [];
    let skipped = 0;
    for (const it of items) {
      const place = placeOf(it.flags);
      if (!place) { skipped++; continue; }
      const game = deps.find(it.id);
      (game ? have : fresh).push({ it, place, game, on: true });
    }
    const counts = (rows) => ['Owned', 'Cull', 'Wish'].map((l) => [l, rows.filter((r) => r.place.label === l).length]).filter(([, n]) => n).map(([l, n]) => `${n} ${l}`).join(' · ');
    const addBtn = el('button', { class: 'btn accent', type: 'button' });
    const picked = el('span', { class: 'bc-picked', 'aria-live': 'polite' });
    const sync = () => {
      const n = fresh.filter((r) => r.on).length;
      addBtn.textContent = n ? `Add ${n} game${n > 1 ? 's' : ''}` : 'Nothing to add';
      addBtn.disabled = !n && !have.some((r) => deps.ratingOf(r.game.id) === 0 && starsFrom(r.it.rating) || deps.playsOf(r.game.id) === 0 && r.it.plays);
      picked.textContent = counts(fresh.filter((r) => r.on));
    };
    const rowEl = (r, withBox) => {
      const box = withBox ? el('input', { type: 'checkbox', checked: true, 'aria-label': `Add ${r.it.title}` }) : null;
      if (box) box.addEventListener('change', () => { r.on = box.checked; sync(); });
      const stars5 = starsFrom(r.it.rating);
      return el('label', { class: 'bc-row', 'data-place': r.place.label.toLowerCase() },
        box,
        el('span', { class: 'bc-main' },
          el('b', { text: r.it.title }),
          el('small', { text: [r.it.year, r.it.expansion ? 'Expansion' : '', stars5 ? stars(stars5) : '', r.it.plays ? `${r.it.plays} play${r.it.plays > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') })),
        el('span', { class: 'bc-chip', 'data-place': r.place.label.toLowerCase(), text: r.place.label }),
        el('a', { class: 'bgg-link', href: `https://boardgamegeek.com/boardgame/${r.it.id}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `See ${r.it.title} on BoardGameGeek (opens a new tab)`, onclick: (e) => e.stopPropagation() }, el('span', { text: 'BGG' })));
    };
    const setAll = (on) => { for (const r of fresh) r.on = on; list.querySelectorAll('input[type=checkbox]').forEach((b) => { b.checked = on; }); sync(); };
    const list = el('div', { class: 'bc-list' }, ...fresh.map((r) => rowEl(r, true)));
    const mine = have.filter((r) => deps.ratingOf(r.game.id) === 0 && starsFrom(r.it.rating) || deps.playsOf(r.game.id) === 0 && r.it.plays);
    addBtn.addEventListener('click', () => step3(fresh.filter((r) => r.on), mine));
    body.replaceChildren(
      el('p', { text: fresh.length ? `${fresh.length} game${fresh.length > 1 ? 's' : ''} not on your shelf yet (${counts(fresh)}).` : 'Every game in this collection is already on your shelf.' }),
      el('p', { class: 'quiet', text: `${have.length} already on your shelf${mine.length ? `, ${mine.length} of them will get a missing rating or play count` : ''}. ${skipped ? `${skipped} only rated or played, not on any list, skipped.` : ''}${truncated ? ' Only the first part of a long collection could be read.' : ''}` }),
      fresh.length ? el('div', { class: 'btns' }, el('button', { class: 'btn ghost', type: 'button', text: 'Tick all', onclick: () => setAll(true) }), el('button', { class: 'btn ghost', type: 'button', text: 'Untick all', onclick: () => setAll(false) })) : null,
      list,
      el('div', { class: 'bc-foot' }, picked, el('div', { class: 'btns' }, addBtn, el('button', { class: 'btn ghost', type: 'button', text: 'Back', onclick: step1 }))));
    sync();
  }

  // ---- step 3: add, then offer the covers and details
  async function step3(rows, mine) {
    body.replaceChildren(el('p', { class: 'muted', text: 'Adding…' }));
    let ids = [], filled = 0;
    try {
      ids = await deps.addGames(rows.map((r) => toNewGame(r.it, r.place)));
      filled = await deps.fillBlanks(mine.map((r) => ({ id: r.game.id, rating: starsFrom(r.it.rating), plays: r.it.plays })));
    } catch (e) { body.replaceChildren(el('p', { class: 'bad', role: 'alert', text: e.message || 'That did not work.' }), el('div', { class: 'btns' }, el('button', { class: 'btn ghost', type: 'button', text: 'Back', onclick: step1 }))); return; }
    const parts = ['Owned', 'Cull', 'Wish'].map((l) => [l, rows.filter((r) => r.place.label === l).length]).filter(([, n]) => n).map(([l, n]) => `${n} ${l}`);
    const text = `${ids.length ? `Added ${ids.length} game${ids.length > 1 ? 's' : ''} (${parts.join(', ')})` : 'No new games'}${filled ? `, filled in ${filled} rating${filled > 1 ? 's' : ''} or play count${filled > 1 ? 's' : ''}` : ''}`;
    deps.afterAdd(ids, text);
    const prog = el('p', { class: 'muted', 'aria-live': 'polite' });
    const more = el('div', { class: 'btns' });
    const live = ids.length && (await deps.lookupOn());
    body.replaceChildren(el('p', { text: `${text}.` }),
      live ? el('p', { class: 'quiet', text: 'They have a name, link, year and, from the CSV, players, time and weight. Fetch their box covers and full details from BoardGameGeek now? It takes a few seconds per game, so a long list takes a while. You can close this window to stop; the games already done keep their covers.' }) : (ids.length ? el('p', { class: 'quiet', text: 'Covers and full details are fetched when Hidden Shelf runs with start.bat or serve.py on your computer. Choose the same file on the Add a game page again then, or open each game.' }) : null),
      prog, more);
    const done = el('button', { class: 'btn ghost', type: 'button', text: 'Done', onclick: () => dlg.close() });
    if (live) {
      const fetchBtn = el('button', { class: 'btn accent', type: 'button', text: `Get covers and details (${ids.length})` });
      fetchBtn.addEventListener('click', async () => {
        fetchBtn.disabled = true;
        const n = await deps.enrich(ids, (i, t) => { prog.textContent = `${i} of ${ids.length}: ${t}`; }, () => stop);
        prog.textContent = stop ? `Stopped after ${n} of ${ids.length}.` : `Done: ${n} of ${ids.length} games got a cover and details.`;
      });
      more.append(fetchBtn);
    }
    more.append(done);
  }

  step2(coll);
  if (!dlg.open) dlg.showModal();
}
