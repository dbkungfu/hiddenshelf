// Small IndexedDB wrapper. Stores: status (id -> record), images (key -> blob record), meta.
// If IndexedDB is unavailable (some private modes) everything falls back to memory for this session.
const DB_NAME = 'boardgameshelf';
const DB_VERSION = 2;
let dbp = null;
export let persistent = true;
const STORES = ['status', 'images', 'meta', 'media', 'blobs'];
const mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));

function open() {
  if (!dbp) {
    dbp = new Promise((resolve) => {
      try {
        const r = indexedDB.open(DB_NAME, DB_VERSION);
        r.onupgradeneeded = () => {
          const d = r.result;
          for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => { persistent = false; resolve(null); };
        r.onblocked = () => { persistent = false; resolve(null); };
      } catch { persistent = false; resolve(null); }
    });
  }
  return dbp;
}

// "Last saved on this device": the time of the latest change to your own records (statuses, ratings, plays, photos, videos, the game list).
// Not the downloaded covers or the bookkeeping, and not the backup time (that is `lastExport`). It is written in the same save as the change itself,
// so it is there even if the page reloads a moment later.
const USER_STORES = new Set(['status', 'media', 'blobs']);
let savedAt = '';
const isUser = (store, key) => USER_STORES.has(store) || (store === 'meta' && key === 'library');
const scopeFor = (store, key) => (isUser(store, key) && store !== 'meta' ? [store, 'meta'] : store);
function stamp(tx, store, key) {
  if (!isUser(store, key)) return;
  savedAt = new Date().toISOString();
  tx.objectStore('meta').put(savedAt, 'lastSave');
}
const memStamp = (store, key) => { if (isUser(store, key)) { savedAt = new Date().toISOString(); mem.meta.set('lastSave', savedAt); } };
// Every write is announced (store name and keys) so the server sync (sync.js) knows what changed. Listeners must not throw.
const writeFns = new Set();
export const onWrite = (fn) => { writeFns.add(fn); return () => writeFns.delete(fn); };
const told = (store, ks) => { for (const f of writeFns) { try { f(store, ks); } catch (e) { console.warn(e); } } };
export async function lastSaved() { return savedAt || (await get('meta', 'lastSave')) || ''; }

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

export async function get(store, key) {
  const d = await open();
  if (!d) return mem[store].get(key);
  return wrap(d.transaction(store).objectStore(store).get(key));
}
export async function put(store, key, val) {
  told(store, [key]);
  const d = await open();
  if (!d) { mem[store].set(key, val); memStamp(store, key); return; }
  const tx = d.transaction(scopeFor(store, key), 'readwrite');
  tx.objectStore(store).put(val, key);
  stamp(tx, store, key);
  await done(tx);
}
export async function del(store, key) {
  told(store, [key]);
  const d = await open();
  if (!d) { mem[store].delete(key); memStamp(store, key); return; }
  const tx = d.transaction(scopeFor(store, key), 'readwrite');
  tx.objectStore(store).delete(key);
  stamp(tx, store, key);
  await done(tx);
}
export async function keys(store) {
  const d = await open();
  if (!d) return [...mem[store].keys()];
  return wrap(d.transaction(store).objectStore(store).getAllKeys());
}
export async function all(store) {
  const d = await open();
  if (!d) return Object.fromEntries(mem[store]);
  return new Promise((resolve, reject) => {
    const out = {};
    const req = d.transaction(store).objectStore(store).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (c) { out[c.key] = c.value; c.continue(); } else resolve(out);
    };
    req.onerror = () => reject(req.error);
  });
}
export async function putMany(store, entries) {
  told(store, entries.map(([k]) => k));
  const d = await open();
  if (!d) { for (const [k, v] of entries) mem[store].set(k, v); memStamp(store); return; }
  const tx = d.transaction(scopeFor(store), 'readwrite');
  const os = tx.objectStore(store);
  for (const [k, v] of entries) os.put(v, k);
  stamp(tx, store);
  await done(tx);
}
export async function delMany(store, ks) {
  told(store, [...ks]);
  const d = await open();
  if (!d) { for (const k of ks) mem[store].delete(k); memStamp(store); return; }
  const tx = d.transaction(scopeFor(store), 'readwrite');
  const os = tx.objectStore(store);
  for (const k of ks) os.delete(k);
  stamp(tx, store);
  await done(tx);
}
export async function clear(store) {
  const d = await open();
  if (!d) { mem[store].clear(); return; }
  const tx = d.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  await done(tx);
}
export async function ready() { await open(); return persistent; }

/** Ask the browser not to evict our data when space is tight. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* ignore */ }
  return false;
}
export async function estimate() {
  try { return await navigator.storage?.estimate?.(); } catch { return null; }
}
