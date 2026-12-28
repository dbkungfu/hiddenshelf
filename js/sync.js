// Server sync (1.44.0): on a home server (serve.py --server) the shelf itself is kept in the server's data folder,
// and every client (browser) keeps its own copy in step with it.
//
// The shelf travels in five parts, in the same formats as a backup: library (games and details), covers, gallery,
// statuses (statuses, ratings, plays, cull, games you added) and media (your photos, videos and covers). The server
// numbers each part's versions. A client:
//   - pulls every part whose version on the server is newer than the one it last had, and merges it in
//     (newest change wins, the same rule as Restore > Merge);
//   - notes which parts it changed itself (store.onWrite; writes made while applying a pull are not counted),
//     and pushes those parts: statuses and media about 2 s after a change, the heavy parts (games, covers,
//     gallery) at the next start (a restore or the sample is always followed by a reload anyway);
//   - pushes with the version it is based on; if another client got there first the server answers 409, and
//     the client pulls, merges and tries again.
// The notes live in localStorage (shelf.sync.v1), so changes made while the server was unreachable go up later.
import * as store from './store.js';
import * as io from './io.js';
import { editHeaders, noteResponse } from './editlock.js';

const PARTS = ['library', 'covers', 'gallery', 'statuses', 'media'];        // apply order: games before their records
const LIGHT = new Set(['statuses', 'media']);                              // pushed at once; the rest at the next start
const KEY = 'shelf.sync.v1';
const POLL_MS = 30000;

let on = false, muted = 0, busy = null, timer = 0, pollTimer = 0;
let last = { at: '', ok: true, message: '' };
let hooks = { reloadNeeded: () => {}, changed: () => {}, status: () => {} };

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
let st = load() || { ver: {}, dirty: {} };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* storage full or blocked */ } };

const partsOf = (name, keys) => {
  if (name === 'status') return ['statuses'];
  if (name === 'media' || name === 'blobs') return ['media'];
  if (name === 'meta') return keys.includes('library') ? ['library'] : [];
  if (name === 'images') return [...new Set(keys.map((k) => (String(k).startsWith('gallery:') ? 'gallery' : 'covers')))];
  return [];
};

// Count every change this device makes, even before the server is reached, so it is sent later.
store.onWrite((name, keys) => {
  if (muted) return;
  const ps = partsOf(name, keys);
  if (!ps.length) return;
  for (const p of ps) st.dirty[p] = true;
  save();
  if (on && ps.some((p) => LIGHT.has(p))) { clearTimeout(timer); timer = setTimeout(() => syncNow(), 2000); }
});

export const enabled = () => on;
export const lastResult = () => last;

const api = async (path, opts = {}) => {
  const r = await fetch(`api/${path}`, { cache: 'no-store', ...opts, headers: editHeaders(opts.headers) });   // the edit lock's pass (1.60.0)
  return noteResponse(r);
};

/** Start syncing if the helper keeps a shelf. hooks: reloadNeeded() when games or images arrived, changed() after any pull, status(last). */
export async function start(h = {}) {
  hooks = { ...hooks, ...h };
  let info;
  try { info = await (await api('sync', { signal: AbortSignal.timeout(4000) })).json(); } catch { return false; }
  if (!info?.enabled) return false;
  on = true;
  if (!load()) {                                       // first time this client meets the server: whatever it already has goes up too
    const lib = await store.get('meta', 'library');
    const any = lib?.index?.games?.length || (await store.keys('status')).length || (await store.keys('media')).length;
    if (any) for (const p of PARTS) st.dirty[p] = true;
    save();
  }
  await syncNow({ boot: true, info });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  window.addEventListener('focus', () => syncNow());
  pollTimer = setInterval(() => { if (!document.hidden) syncNow(); }, POLL_MS);
  return true;
}

/** Pull what is newer, then push what changed here. Runs one at a time. */
export function syncNow(opts = {}) {
  if (!on) return Promise.resolve(last);
  if (busy) return busy.then(() => (opts.again ? last : syncNow({ ...opts, again: true })));
  busy = run(opts).finally(() => { busy = null; });
  return busy;
}

async function run({ boot = false, info = null } = {}) {
  let reload = false;
  try {
    for (let round = 0; round < 4; round++) {
      const srv = round === 0 && info ? info : await (await api('sync', { signal: AbortSignal.timeout(6000) })).json();
      if (!srv?.enabled) { on = false; clearInterval(pollTimer); return last; }
      reload = (await pull(srv.parts || {})) || reload;
      const conflict = await push(boot);
      if (!conflict) break;
    }
    last = { at: new Date().toISOString(), ok: true, message: '' };
  } catch (e) {
    const plain = e instanceof TypeError || e?.name === 'TimeoutError' || !e?.message;           // network trouble: say it plainly
    last = { at: last.at, ok: false, message: plain ? 'The server could not be reached.' : (/[.!?]$/.test(e.message) ? e.message : `${e.message}.`) };
  }
  hooks.status(last);
  if (reload) hooks.reloadNeeded(boot);
  return last;
}

async function pull(parts) {
  const want = PARTS.filter((p) => (parts[p]?.ver || 0) > (st.ver[p] || 0));
  if (!want.length) return false;
  const files = [], vers = {};
  for (const p of want) {
    const r = await api(`sync/${p}`);
    if (!r.ok) continue;
    vers[p] = Number(r.headers.get('X-Shelf-Version')) || parts[p].ver;
    files.push(new File([await r.text()], `${p}.json`, { type: 'application/json' }));
  }
  if (!files.length) return false;
  const read = await io.readImport(files);
  muted++;
  try {
    const report = await io.applyImport(read, 'merge', () => {}, { trusted: true });
    const bad = report.filter((x) => !x.ok);
    if (bad.length) console.warn('Server sync: some parts could not be applied', bad);
  } finally { muted--; }
  // only parts this app could read count as received: a file in a newer format (from an updated client) is fetched
  // again after this app updates, instead of being skipped for good
  const readOk = new Set(read.items.map((i) => i.name));
  for (const [p, v] of Object.entries(vers)) if (readOk.has(`${p}.json`)) st.ver[p] = v;
  save();
  hooks.changed();
  return want.some((p) => !LIGHT.has(p));
}

/** Returns true if another client got there first (pull and try again). */
async function push(boot) {
  for (const p of PARTS) {
    if (!st.dirty[p] || (!boot && !LIGHT.has(p))) continue;
    const obj = await io.buildPart(p);
    if (!obj) { delete st.dirty[p]; save(); continue; }               // nothing of this kind here (an empty library)
    const r = await api(`sync/${p}?base=${st.ver[p] || 0}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409) return true;
    if (!r.ok) throw new Error(j.error || `The server answered ${r.status}.`);
    st.ver[p] = j.ver;
    delete st.dirty[p];
    save();
  }
  return false;
}

/** Things for the menu: is sync on, when did it last work, is anything still waiting to go up. */
export const summary = () => ({ on, ...last, waiting: Object.keys(st.dirty).filter((k) => st.dirty[k]) });
