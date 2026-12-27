// Ownership status per game. The master data says every game is "owned" (unless it says
// otherwise); this layer holds the changes you make in the app (sold / given away / wish / back to
// owned), each with a timestamp so two devices can be merged: the newer change for each game wins.
//
// A "wish" game that is not in the game data yet is a placeholder record with the id "wish:<id>"
// and a title (and optionally a BoardGameGeek id). It is stored here too, so it travels in the
// same statuses file. Removing one keeps a small tombstone (deleted: true) so the removal merges.
import * as store from './store.js';
import { nowISO, todayISO } from './util.js';
import { assertEditable } from './mode.js';

export const STATUSES = ['owned', 'sold', 'given_away', 'wish'];
export const STATUS_LABEL = { owned: 'Owned', sold: 'Sold', given_away: 'Given away', wish: 'Wish' };

const map = new Map();           // id -> { status, date, note, updated_at, [title, bgg, added_at, deleted] }
const listeners = new Set();
let defaultFn = () => 'owned';   // what a game with no record counts as (the data file can say "wish")

export const setDefault = (fn) => { defaultFn = fn; };
const KEEP = ['title', 'bgg', 'info', 'added_at', 'deleted', 'cull', 'cull_reason', 'rating', 'plays', 'last_played', 'box', 'solo', 'solo_kind', 'copy'];
const extras = (rec) => Object.fromEntries(KEEP.filter((k) => rec?.[k] !== undefined && rec[k] !== '' && rec[k] !== null).map((k) => [k, rec[k]]));

export async function load() {
  const rows = await store.all('status');
  for (const [id, rec] of Object.entries(rows)) map.set(id, rec);
}

export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
// One listener failing must never undo the others, or the code that saved the change and is waiting for this call to return.
const emit = (ids) => listeners.forEach((fn) => { try { fn(ids); } catch (e) { console.error('A change listener failed:', e); } });

export const get = (id) => map.get(id) || null;
export const statusOf = (id) => map.get(id)?.status || defaultFn(id) || 'owned';
export const all = () => Object.fromEntries(map);
export const size = () => map.size;
export const isPlaceholder = (id) => id.startsWith('wish:');

export async function set(id, status, { date = '', note = '' } = {}) {
  assertEditable();
  const dated = status === 'sold' || status === 'given_away';
  const rec = { status, date: dated ? date : '', note: status === 'owned' ? '' : note, ...extras(map.get(id)), updated_at: nowISO() };
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
  return rec;
}

// ---- many games at once (wall selection) ------------------------------------------
// One write and one change notice for the whole batch; the snapshot lets the caller offer Undo.
export const snapshot = (ids) => new Map(ids.map((id) => [id, map.get(id) || null]));

export async function restore(snap) {
  assertEditable();
  const writes = [], dels = [];
  for (const [id, prev] of snap) {
    if (prev) { map.set(id, { ...prev, updated_at: nowISO() }); writes.push([id, map.get(id)]); }
    else { map.delete(id); dels.push(id); }
  }
  if (writes.length) await store.putMany('status', writes);
  if (dels.length) await store.delMany('status', dels);
  emit([...snap.keys()]);
}

/** Set the status of many games. Dates and notes already on a game are kept. */
export async function setMany(ids, st, { date = '' } = {}) {
  assertEditable();
  const dated = st === 'sold' || st === 'given_away';
  const writes = ids.map((id) => {
    const prev = map.get(id);
    const rec = { status: st, date: dated ? (prev?.date || date) : '', note: st === 'owned' ? '' : (prev?.note || ''), ...extras(prev), updated_at: nowISO() };
    map.set(id, rec);
    return [id, rec];
  });
  await store.putMany('status', writes);
  emit(ids);
}

/** The record for a game after its cull flag changed. reason: undefined keeps the one it has, '' clears it. Taking a game off the list clears it too. */
function cullRec(id, on, reason) {
  const prev = map.get(id);
  const rec = { status: prev?.status || statusOf(id), date: prev?.date || '', note: prev?.note || '', ...extras(prev), cull: !!on, updated_at: nowISO() };
  if (!on || reason === '') delete rec.cull_reason;
  else if (reason !== undefined) rec.cull_reason = String(reason).trim().slice(0, 60);
  return rec;
}

export async function setCullMany(ids, on, reason) {
  assertEditable();
  const writes = ids.map((id) => {
    const rec = cullRec(id, on, reason);
    map.set(id, rec);
    return [id, rec];
  });
  await store.putMany('status', writes);
  emit(ids);
}

// ---- cull flag ----------------------------------------------------------------
// "Candidate to cull": a note to yourself on a game you own. It is kept on the same record as the
// status, so it exports and merges with it. Unmarking stores cull:false so the removal merges too.
export const isCull = (id) => !!map.get(id)?.cull;
export const cullReasonOf = (id) => (map.get(id)?.cull ? map.get(id)?.cull_reason || '' : '');
/** Put a game on the cull list (or take it off). reason is the "why": text, '' for none, or leave it out to keep the one it has (file format 1.10). */
export async function setCull(id, on, reason) {
  assertEditable();
  const rec = cullRec(id, on, reason);
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
  return rec;
}

// ---- star rating ------------------------------------------------------------------
// Your own 1 to 5 stars for a game (file format 1.11), kept on the same record as the status so it exports and merges with it.
// 0 means "not rated": the field is simply left out, and because the newer record for a game wins as a whole, that merges too.
export const ratingOf = (id) => map.get(id)?.rating || 0;
export async function setRating(id, n) {
  assertEditable();
  const stars = Math.max(0, Math.min(5, Math.round(Number(n)) || 0));
  const prev = map.get(id);
  const rec = { status: prev?.status || statusOf(id), date: prev?.date || '', note: prev?.note || '', ...extras(prev), updated_at: nowISO() };
  if (stars) rec.rating = stars; else delete rec.rating;
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
  return rec;
}

// ---- box size ---------------------------------------------------------------------
// Your own box size for a game, which wins over the one in the game data (your copy may be another
// edition). '' means "use the game data"; 'random' means "let the shelf pick". Kept on the same record as
// the status (file format 1.9), so it exports and merges with it.
export const BOX_SIZES = ['small', 'thin', 'medium', 'large', 'xlarge'];
export const BOX_LABEL = { small: 'Small', thin: 'Thin', medium: 'Medium', large: 'Large', xlarge: 'Extra large', random: 'Random' };
export const boxOf = (id) => map.get(id)?.box || '';
export async function setBox(id, size) {
  assertEditable();
  if (size && size !== 'random' && !BOX_SIZES.includes(size)) throw new Error('Unknown box size.');
  const prev = map.get(id);
  const rec = { status: prev?.status || statusOf(id), date: prev?.date || '', note: prev?.note || '', ...extras(prev), box: size || '', updated_at: nowISO() };
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
  return rec;
}

// ---- playable solo, your own say (1.57.4) -------------------------------------------
/** true or false if you set it for this game (e.g. a fan-made solo variant), undefined to follow BGG / the game data. */
export const soloOf = (id) => (typeof map.get(id)?.solo === 'boolean' ? map.get(id).solo : undefined);
/** Which kind of solo you said (1.57.9): 'official', 'app' (official, needs an app) or 'fan'; '' if you only said yes/no. */
export const soloKindOf = (id) => (map.get(id)?.solo === true && ['official', 'app', 'fan'].includes(map.get(id)?.solo_kind) ? map.get(id).solo_kind : '');
/** v: true, false, '' to follow BGG / the game data again, or (1.57.9) 'official', 'app', 'fan' for a yes of that kind. */
export async function setSolo(id, v) {
  assertEditable();
  const prev = map.get(id);
  const rec = { status: prev?.status || statusOf(id), date: prev?.date || '', note: prev?.note || '', ...extras(prev), updated_at: nowISO() };
  delete rec.solo_kind;
  if (['official', 'app', 'fan'].includes(v)) { rec.solo = true; rec.solo_kind = v; }
  else if (typeof v === 'boolean') rec.solo = v; else delete rec.solo;
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
  return rec;
}

// ---- genuine, bootleg or print-and-play (1.59.0) ----------------------------------------
export const COPY_KINDS = ['genuine', 'bootleg', 'pnp'];
export const copyOf = (id) => (COPY_KINDS.includes(map.get(id)?.copy) ? map.get(id).copy : 'genuine');
export async function setCopy(id, kind) {
  assertEditable();
  if (!COPY_KINDS.includes(kind)) throw new Error('Unknown kind of copy.');
  const prev = map.get(id);
  const rec = { status: prev?.status || statusOf(id), date: prev?.date || '', note: prev?.note || '', ...extras(prev), updated_at: nowISO() };
  if (kind === 'genuine') delete rec.copy; else rec.copy = kind;        // genuine is the default, so it is not stored
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
  return rec;
}

// ---- play log -------------------------------------------------------------------
// A count and the date of the last play, kept on the same record as the status (file format 1.8), so
// they export and merge with it: the newer record for a game wins as a whole.
export const playsOf = (id) => map.get(id)?.plays || 0;
export const lastPlayed = (id) => map.get(id)?.last_played || '';
async function writePlays(id, plays, last) {
  assertEditable();
  const prev = map.get(id);
  const rec = { status: prev?.status || statusOf(id), date: prev?.date || '', note: prev?.note || '', ...extras(prev), plays, last_played: last, updated_at: nowISO() };
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
}
/** Log one play (today unless a date is given). Returns an undo function. */
export async function logPlay(id, date = todayISO()) {
  const snap = snapshot([id]);
  const last = lastPlayed(id);
  await writePlays(id, playsOf(id) + 1, last && last > date ? last : date);
  return () => restore(snap);
}
/** Take one play off again (a slip of the finger). */
export async function unlogPlay(id) {
  assertEditable();
  const n = playsOf(id);
  if (n <= 0) return;
  await writePlays(id, n - 1, n - 1 === 0 ? '' : lastPlayed(id));
}

// ---- wish games that are not in the data yet -------------------------------
/** Live placeholder records as [id, record] pairs. */
export const placeholders = () => [...map].filter(([id, r]) => isPlaceholder(id) && r.title && !r.deleted);

export async function addWish({ title, bgg = '', note = '', info = null }) {
  assertEditable();
  const id = `wish:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const rec = { status: 'wish', date: '', note, title, ...(bgg ? { bgg: String(bgg) } : {}), ...(info ? { info } : {}), added_at: nowISO(), updated_at: nowISO() };
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
  return id;
}

/**
 * Add many games at once (from a BoardGameGeek collection). Each item: { title, bgg, info, status: 'owned' | 'wish',
 * cull, rating, plays }. One save and one change notice for all of them. Returns the new ids.
 */
export async function addGames(items) {
  assertEditable();
  const ids = [], writes = [];
  const t0 = Date.now();
  items.forEach((it, i) => {
    const id = `wish:${(t0 + i).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const rec = {
      status: it.status === 'owned' ? 'owned' : 'wish', date: '', note: it.note || '', title: it.title,
      ...(it.bgg ? { bgg: String(it.bgg) } : {}), ...(it.info ? { info: it.info } : {}),
      ...(it.cull ? { cull: true } : {}), ...(it.rating ? { rating: it.rating } : {}), ...(it.plays ? { plays: it.plays } : {}),
      added_at: nowISO(), updated_at: nowISO(),
    };
    map.set(id, rec); writes.push([id, rec]); ids.push(id);
  });
  await store.putMany('status', writes);
  emit(ids);
  return ids;
}

/** For games already on the shelf: put in a rating or a play count only where there is none yet. entries: [{ id, rating, plays }]. */
export async function fillBlanks(entries) {
  assertEditable();
  const writes = [], touched = [];
  for (const { id, rating, plays } of entries) {
    const prev = map.get(id);
    const rec = { status: prev?.status || statusOf(id), date: prev?.date || '', note: prev?.note || '', ...extras(prev), updated_at: nowISO() };
    let changed = false;
    if (rating && !rec.rating) { rec.rating = rating; changed = true; }
    if (plays && !(rec.plays > 0)) { rec.plays = plays; changed = true; }
    if (!changed) continue;
    map.set(id, rec); writes.push([id, rec]); touched.push(id);
  }
  if (writes.length) { await store.putMany('status', writes); emit(touched); }
  return touched.length;
}

/** Fill in a placeholder's details once they are known (the new fields win; what was there stays where there is nothing new). */
export async function setInfo(id, info) {
  assertEditable();
  const prev = map.get(id);
  if (!prev || !isPlaceholder(id)) return;
  const merged = { ...(prev.info || {}), ...Object.fromEntries(Object.entries(info || {}).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length))) };
  const rec = { ...prev, info: merged, updated_at: nowISO() };
  map.set(id, rec);
  await store.put('status', id, rec);
  emit([id]);
}

/** True if this game was deleted (1.49.4: any game, not only the ones you added). */
export const isDeleted = (id) => !!map.get(id)?.deleted;

/** Delete a game for good (1.49.4): its status, rating, plays and notes go, on every device (a small tombstone
 *  record syncs the removal). Works for games from the game data and games you added. Returns an undo function. */
export async function deleteGame(id) {
  assertEditable();
  const prev = map.get(id) || null;
  const dead = { ...(prev || { status: statusOf(id), date: '', note: '' }), deleted: true, updated_at: nowISO() };
  map.set(id, dead);
  await store.put('status', id, dead);
  emit([id]);
  return async () => {
    const back = { ...(prev || { status: dead.status, date: '', note: '' }), updated_at: nowISO() };
    delete back.deleted;
    map.set(id, back);
    await store.put('status', id, back);
    emit([id]);
  };
}

/** Merge incoming records. mode: 'merge' (newer wins) or 'replace'. Returns counts. */
export async function importRecords(records, mode = 'merge') {
  let applied = 0, kept = 0;
  if (mode === 'replace') {
    await store.clear('status');
    map.clear();
  }
  const writes = [];
  for (const [id, rec] of Object.entries(records || {})) {
    if (!rec || !rec.status || !STATUSES.includes(rec.status)) continue;
    const mine = map.get(id);
    if (!mine || (rec.updated_at || '') > (mine.updated_at || '')) {
      const clean = { status: rec.status, date: rec.date || '', note: rec.note || '', ...extras(rec), updated_at: rec.updated_at || nowISO() };
      map.set(id, clean); writes.push([id, clean]); applied++;
    } else kept++;
  }
  if (writes.length) await store.putMany('status', writes);
  emit(Object.keys(records || {}));
  return { applied, kept };
}
