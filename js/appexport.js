// "Export for another app": pick the app, name the topic, tap games across into a ranked list, get one zip.
// Each app is a small entry in APPS, so adding another later means adding one object, not a new screen.
import { $, el, fill, norm } from './util.js';
import { makeZip } from './zip.js';
import { deliver } from './io.js';

/** Safe file name part: letters and digits are kept, every run of spaces or symbols becomes one "_". */
export function cleanName(s, fallback = 'game') {
  const t = String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 80).replace(/_+$/g, '');
  return t || fallback;
}

/** Cover picture as PNG bytes, at the size it is stored (nothing is enlarged). */
async function coverPng(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close?.();
  const png = await new Promise((res) => c.toBlob(res, 'image/png'));
  if (!png) throw new Error('Could not make a PNG.');
  return new Uint8Array(await png.arrayBuffer());
}

export const APPS = [
  {
    id: 'topshelf',
    name: 'Top Shelf Exporter',
    link: 'https://github.com/dbkungfu/topshelf',
    blurb: 'A zip of PNG box covers, one per game, named after the game, in your ranking order.',
    zipSuffix: '',
    async build(games, { cover, onProgress }) {
      const files = [], skipped = [], used = new Set();
      for (const [i, g] of games.entries()) {
        onProgress(i, games.length);
        try {
          const url = await cover(g);
          if (!url) throw new Error('no cover on this device');
          let base = cleanName(g.title, `game_${i + 1}`), name = base, n = 2;
          while (used.has(name.toLowerCase())) name = `${base}_${n++}`;
          used.add(name.toLowerCase());
          files.push({ name: `${name}.png`, data: await coverPng(url) });
        } catch (e) {
          skipped.push(`${g.title}: ${e.message || 'could not be converted'}`);
        }
      }
      onProgress(games.length, games.length);
      return { files, skipped };
    },
  },
];

/**
 * ctx: { games: [game], initial: [id] (ticked games, in shown order), cover(game) -> Promise<url|null>,
 *        statusOf(id) -> 'owned'|'sold'|'given_away'|'wish', labels: { status: label } }
 * Two lists side by side: every game on the left (tap to add), your ranked list on the right (drag to reorder).
 * On a phone the two lists share the space and a switch at the top flips between them.
 */
export function openAppExport(ctx) {
  const dlg = $('#appExport'), body = $('#appExportBody');
  const byId = new Map(ctx.games.map((g) => [g.id, g]));
  const all = [...ctx.games].sort((a, b) => a.title.localeCompare(b.title));
  const GROUPS = ['owned', 'sold', 'given_away', 'wish'];
  const countOf = (st) => all.filter((g) => ctx.statusOf(g.id) === st).length;
  let app = APPS[0];
  let topic = '';
  let ids = ctx.initial.filter((id) => byId.has(id));
  let q = '';
  let filter = countOf('owned') ? 'owned' : 'all';   // starts on the games you own
  let pane = 'pick';

  const zipName = () => `${cleanName(topic, 'Top_Shelf_games')}.zip`;
  const close = () => dlg.close();

  const listEl = el('ol', { class: 'aelist', 'aria-label': 'Games to export, in order' });
  const listScroll = el('div', { class: 'aescroll' }, listEl);
  const countEl = el('span', { class: 'aecount' });
  const nameEl = el('code', { class: 'aename' });
  const goBtn = el('button', { class: 'btn accent', type: 'button' });
  const status = el('p', { class: 'aestatus', 'aria-live': 'polite' });
  const listTab = el('button', { type: 'button', 'aria-pressed': 'false' });
  const pickTab = el('button', { type: 'button', 'aria-pressed': 'true', text: 'Pick games' });

  // ---- the ranked list (right) -----------------------------------------------
  const syncMeta = () => {
    countEl.textContent = ids.length ? `${ids.length} game${ids.length > 1 ? 's' : ''}` : 'Nothing yet';
    listTab.textContent = `Your list (${ids.length})`;
    nameEl.textContent = zipName();
    goBtn.textContent = ids.length ? `Export ${ids.length} image${ids.length > 1 ? 's' : ''} (.zip)` : 'Export (.zip)';
    goBtn.disabled = !ids.length;
    [...listEl.children].forEach((li, i) => { li.querySelector('.rk').textContent = i + 1; });
    syncPicks();
  };

  const remove = (id) => {
    ids = ids.filter((x) => x !== id);
    listEl.querySelector(`[data-id="${CSS.escape(id)}"]`)?.remove();
    syncMeta();
  };

  const row = (id) => {
    const g = byId.get(id);
    const li = el('li', { class: 'aerow', dataset: { id } });
    const grip = el('button', { class: 'grip', type: 'button', 'aria-label': `Move ${g.title}. Drag, or press the up and down arrows.` },
      el('span', { class: 'dots', 'aria-hidden': 'true' }));
    const img = el('img', { alt: '', draggable: 'false' });
    if (g.ph) img.src = g.ph;
    li.append(grip, el('span', { class: 'rk' }), img,
      el('span', { class: 'tt' }, el('b', { text: g.title }), g.year ? el('small', { text: String(g.year) }) : null),
      el('button', { class: 'rm', type: 'button', 'aria-label': `Remove ${g.title}`, onclick: () => remove(id) },
        el('span', { 'aria-hidden': 'true', text: '×' })));
    grip.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const other = e.key === 'ArrowUp' ? li.previousElementSibling : li.nextElementSibling;
      if (!other) return;
      e.key === 'ArrowUp' ? li.after(other) : li.before(other);
      ids = [...listEl.children].map((x) => x.dataset.id); syncMeta(); grip.focus();
    });
    grip.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      li.classList.add('drag');
      const scroller = listScroll;
      const move = (ev) => {
        const y = ev.clientY;
        const prev = li.previousElementSibling, next = li.nextElementSibling;
        // the row under the finger is never moved itself (moving it would drop the pointer capture); its neighbour hops over it
        if (prev) { const r = prev.getBoundingClientRect(); if (y < r.top + r.height / 2) li.after(prev); }
        if (next) { const r = next.getBoundingClientRect(); if (y > r.top + r.height / 2) li.before(next); }
        const sr = scroller.getBoundingClientRect();           // nudge the scrolling when the finger nears an edge
        if (y < sr.top + 36) scroller.scrollTop -= 12; else if (y > sr.bottom - 36) scroller.scrollTop += 12;
        syncMeta();
      };
      const up = () => {
        li.classList.remove('drag');
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        ids = [...listEl.children].map((x) => x.dataset.id); syncMeta();
      };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    return li;
  };

  const add = (id, { scroll = true } = {}) => {
    if (ids.includes(id) || !byId.has(id)) return;
    ids.push(id); listEl.append(row(id)); syncMeta();
    if (scroll) requestAnimationFrame(() => { listEl.lastElementChild?.scrollIntoView({ block: 'nearest' }); });
  };

  // ---- every game (left): tap to add, tap again to take off ------------------------
  const picks = new Map();
  for (const g of all) {
    const img = el('img', { alt: '', draggable: 'false', loading: 'lazy' });
    if (g.ph) img.src = g.ph;
    const mark = el('span', { class: 'mark', 'aria-hidden': 'true' });
    const b = el('button', { type: 'button', class: 'aepick', 'aria-pressed': 'false', 'aria-label': g.title },
      img, el('span', { class: 'tt' }, el('b', { text: g.title }), g.year ? el('small', { text: String(g.year) }) : null), mark);
    b.onclick = () => (ids.includes(g.id) ? remove(g.id) : add(g.id));
    picks.set(g.id, { b, mark });
  }
  const pickList = el('div', { class: 'aepicks' }, ...[...picks.values()].map((p) => p.b));
  const noneEl = el('p', { class: 'aenone', text: 'No game matches. Try another group or clear the search.', hidden: true });
  const pickScroll = el('div', { class: 'aescroll' }, pickList, noneEl);

  const nq = () => norm(q.trim());
  const isShown = (g) => (filter === 'all' || ctx.statusOf(g.id) === filter) && (!nq() || norm(g.title).includes(nq()));
  const shown = () => all.filter(isShown);

  const addShownBtn = el('button', { class: 'btn ghost sm', type: 'button' });
  const newestBtn = el('button', { class: 'btn ghost sm', type: 'button', text: 'Add the 10 newest' });
  addShownBtn.onclick = () => shown().forEach((g) => add(g.id, { scroll: false }));
  newestBtn.onclick = () => shown().filter((g) => !ids.includes(g.id)).sort((a, b) => (b.year || 0) - (a.year || 0)).slice(0, 10).forEach((g) => add(g.id, { scroll: false }));

  function syncPicks() {
    const rank = new Map(ids.map((id, i) => [id, i + 1]));
    let visible = 0, left = 0;
    for (const g of all) {
      const p = picks.get(g.id), on = rank.has(g.id), show = isShown(g);
      p.b.hidden = !show;
      p.b.classList.toggle('on', on);
      p.b.setAttribute('aria-pressed', String(on));
      p.mark.textContent = on ? String(rank.get(g.id)) : '+';
      if (show) { visible++; if (!on) left++; }
    }
    noneEl.hidden = visible > 0;
    addShownBtn.textContent = left ? (left === visible ? `Add all ${left}` : `Add ${left} shown`) : 'All added';
    addShownBtn.disabled = !left;
    newestBtn.disabled = !left;
  }

  const search = el('input', { type: 'search', placeholder: 'Search by name (optional)', 'aria-label': 'Search the games', autocomplete: 'off' });
  search.addEventListener('input', () => { q = search.value; syncPicks(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const m = shown().find((g) => !ids.includes(g.id)); if (m) add(m.id); } });

  const groupChips = GROUPS.map((st) => ({ id: st, label: ctx.labels?.[st] || st, n: countOf(st) })).filter((c) => c.n);
  const chipDefs = groupChips.length > 1 ? [{ id: 'all', label: 'All', n: all.length }, ...groupChips] : groupChips;   // "All" would only repeat the one group
  const chipEls = chipDefs.map((c) => {
    const b = el('button', { type: 'button', class: 'aechip', 'aria-pressed': String(c.id === filter) }, c.label, el('small', { text: String(c.n) }));
    b.onclick = () => { filter = c.id; chipEls.forEach((x, i) => x.setAttribute('aria-pressed', String(chipDefs[i].id === filter))); syncPicks(); pickScroll.scrollTop = 0; };
    return b;
  });

  // ---- choosing the app and the topic ------------------------------------------
  const appCards = APPS.map((a) => {
    const b = el('button', { type: 'button', class: 'ichoice rec', role: 'radio', 'aria-checked': String(a === app) },
      el('b', { text: a.name }), el('span', { text: a.blurb }));
    b.onclick = () => { app = a; appCards.forEach((c, i) => c.setAttribute('aria-checked', String(APPS[i] === app))); showNote(); };
    return b;
  });
  const noteEl = el('p', { class: 'hint' });
  const showNote = () => fill(noteEl, app.link ? ['Note: ', el('a', { href: app.link, target: '_blank', rel: 'noopener noreferrer', text: app.link })] : null);
  showNote();

  const topicEl = el('input', { type: 'text', placeholder: 'My top 10 solo games', 'aria-label': 'Topic', maxlength: '80', autocomplete: 'off' });
  topicEl.addEventListener('input', () => { topic = topicEl.value; syncMeta(); });

  const clearBtn = el('button', { class: 'btn ghost sm', type: 'button', text: 'Clear list', onclick: () => { ids = []; fill(listEl); syncMeta(); } });

  // ---- the two panes ------------------------------------------------------------
  const cols = el('div', { class: 'aecols', dataset: { pane } });
  const setPane = (p) => {
    pane = cols.dataset.pane = p;
    pickTab.setAttribute('aria-pressed', String(p === 'pick')); listTab.setAttribute('aria-pressed', String(p === 'list'));
  };
  pickTab.onclick = () => setPane('pick'); listTab.onclick = () => setPane('list');
  cols.append(
    el('section', { class: 'aepane pick', 'aria-label': 'All your games' },
      el('div', { class: 'aechips', role: 'group', 'aria-label': 'Show games that are' }, ...chipEls),
      el('div', { class: 'aesearch' }, search),
      el('div', { class: 'btns aequick' }, addShownBtn, newestBtn),
      pickScroll),
    el('section', { class: 'aepane list', 'aria-label': 'Your ranked list' },
      el('div', { class: 'aehead' }, el('span', { class: 'lbl', text: 'Your list, in order' }), countEl),
      el('div', { class: 'btns aequick' }, clearBtn, el('span', { class: 'aehelp', text: 'Drag the dots to re-rank' })),
      listScroll));

  goBtn.onclick = async () => {
    const games = ids.map((id) => byId.get(id));
    goBtn.disabled = true;
    try {
      const { files, skipped } = await app.build(games, {
        cover: ctx.cover,
        onProgress: (i, n) => { status.textContent = i < n ? `Making images… ${i + 1} of ${n}` : 'Packing the zip…'; },
      });
      if (!files.length) throw new Error('None of these games has a cover on this device yet, so there was nothing to put in the zip.');
      const name = zipName();
      const how = await deliver(await makeZip(files), name);
      if (how === 'cancelled') { status.textContent = ''; goBtn.disabled = false; return; }
      fill(body,
        el('p', { text: `${how === 'shared' ? 'Shared' : 'Saved'} ${name} with ${files.length} PNG image${files.length > 1 ? 's' : ''}.` }),
        skipped.length ? el('div', { class: 'report' }, el('div', { class: 'bad', text: `${skipped.length} game${skipped.length > 1 ? 's' : ''} left out:` }), ...skipped.map((s) => el('div', { class: 'bad', text: s }))) : null,
        el('div', { class: 'btns' }, el('button', { class: 'btn accent', type: 'button', text: 'Done', onclick: close })));
    } catch (e) {
      status.textContent = e.message || 'That did not work.';
      goBtn.disabled = !ids.length;
    }
  };

  ids.forEach((id) => listEl.append(row(id)));
  fill(body,
    el('div', { class: 'aetop' },
      el('div', { class: 'field' }, el('span', { class: 'lbl', id: 'aeAppLbl', text: 'Export for' }),
        el('div', { class: 'aeapps', role: 'radiogroup', 'aria-labelledby': 'aeAppLbl' }, ...appCards), noteEl),
      el('div', { class: 'field' }, el('label', { text: 'Topic' }), topicEl,
        el('p', { class: 'hint' }, 'The zip will be named ', nameEl))),
    el('div', { class: 'seg aeseg', role: 'group', 'aria-label': 'Show' }, pickTab, listTab),
    cols,
    status,
    el('div', { class: 'btns aefoot' }, goBtn, el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: close })));
  setPane(ids.length ? 'list' : 'pick');
  syncMeta();
  if (!dlg.open) dlg.showModal();
  if (!matchMedia('(pointer: coarse)').matches) topicEl.focus();      // on a phone, focusing a text box would pop the keyboard up
}
