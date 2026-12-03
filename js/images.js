// Image manager. Covers and gallery photos live in IndexedDB as real image blobs.
// Key format: "<kind>:<gameId>:<hash>" - the hash is the source-image hash from the data file,
// so if a picture changes upstream the old copy is simply ignored.
import * as store from './store.js';
import * as media from './media.js';
import { checkCompat } from './util.js';

export const present = new Set();
const urlCache = new Map();   // key -> object URL (insertion order = LRU)
const pending = new Map();    // key -> Promise
const MAX_URLS = 48;

export const kindOfFile = { cover_pack: 'cover', gallery_pack: 'gallery' };

export async function init() {
  (await store.keys('images')).forEach((k) => present.add(k));
}

export const keyFor = (kind, g) => {
  const h = kind === 'cover' ? g.coverHash : g.galleryHash;
  return h ? `${kind}:${g.id}:${h}` : null;
};
export const hasImage = (kind, g) => { const k = keyFor(kind, g); return !!k && present.has(k); };

export function getUrl(kind, g) {
  if (kind === 'cover' && media.coverRec(g.id)) return media.coverUrl(g.id);   // your own cover wins
  const k = keyFor(kind, g);
  if (!k || !present.has(k)) return Promise.resolve(null);
  if (urlCache.has(k)) {
    const u = urlCache.get(k);
    urlCache.delete(k); urlCache.set(k, u);
    return Promise.resolve(u);
  }
  if (pending.has(k)) return pending.get(k);
  const p = (async () => {
    const rec = await store.get('images', k);
    if (!rec) return null;
    const u = URL.createObjectURL(rec.blob);
    urlCache.set(k, u);
    while (urlCache.size > MAX_URLS) {
      const [ok, ou] = urlCache.entries().next().value;
      urlCache.delete(ok);
      URL.revokeObjectURL(ou);
    }
    return u;
  })().finally(() => pending.delete(k));
  pending.set(k, p);
  return p;
}

function b64ToBlob(b64, mime) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: mime });
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Import a parsed cover/gallery pack. Returns { kind, count }. */
export async function importPack(pack, onProgress = () => {}) {
  const kind = kindOfFile[pack.file_type];
  if (!kind) throw new Error('This is not an image pack.');
  const c = checkCompat(pack);
  if (!c.ok) throw new Error(c.message);
  const ids = Object.keys(pack.images || {});
  let n = 0;
  const stale = [];
  for (let i = 0; i < ids.length; i += 10) {
    const batch = [];
    for (const id of ids.slice(i, i + 10)) {
      const im = pack.images[id];
      const key = `${kind}:${id}:${im.h}`;
      batch.push([key, { kind, id, hash: im.h, w: im.w, ht: im.ht, blob: b64ToBlob(im.data, im.mime || 'image/webp') }]);
      for (const old of present) if (old.startsWith(`${kind}:${id}:`) && old !== key) stale.push(old);
    }
    await store.putMany('images', batch);
    batch.forEach(([k]) => present.add(k));
    n += batch.length;
    onProgress(n / ids.length);
    await tick();
  }
  if (stale.length) {
    await store.delMany('images', stale);
    stale.forEach((k) => { present.delete(k); const u = urlCache.get(k); if (u) { URL.revokeObjectURL(u); urlCache.delete(k); } });
  }
  await store.put('meta', `pack:${kind}`, {
    data_version: pack.data_version, schema_version: pack.schema_version,
    generated_on: pack.generated_on, imported_at: new Date().toISOString(), count: ids.length,
  });
  return { kind, count: n };
}

export function coverage(kind, games) {
  const want = games.filter((g) => (kind === 'cover' ? g.coverHash : g.hasGallery));
  const have = want.filter((g) => hasImage(kind, g)).length;
  return { have, want: want.length };
}

/** Re-pack stored images into a pack object (for export). */
export async function buildPack(kind, games, head) {
  const images = {};
  for (const g of games) {
    const k = keyFor(kind, g);
    if (!k || !present.has(k)) continue;
    const rec = await store.get('images', k);
    if (!rec) continue;
    const data = await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result).split(',')[1]);
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(rec.blob);
    });
    images[g.id] = { h: rec.hash, w: rec.w, ht: rec.ht, mime: rec.blob.type || 'image/webp', data };
  }
  return { ...head, file_type: kind === 'cover' ? 'cover_pack' : 'gallery_pack', image_format: 'webp', images };
}
