// Your own photos and videos, plus "hidden for good" marks on the built-in BGG photo and
// researched videos.
//
// Records (small, in the "media" store):
//   photo : { key, kind:'photo', game, id, w, h, name, added_at, updated_at, deleted? }   image bytes live in "blobs"
//   video : { key, kind:'video', game, id (YouTube id), url, title, channel, added_at, updated_at, deleted? }
//   hide  : { key, kind:'hide',  game, hk ('gallery' or 'v:<id>'), hidden:true, updated_at }
//   app   : { key, kind:'app',   game, app_kind ('bga','steam','ios','android','tts','tabletopia','vgg','fan','web'), url, title, note,
//           use ('digital' | 'companion', 1.51.0), added_at, updated_at, deleted? }   digital versions, companion and fan-made apps (1.50.0). Older app versions
//           keep these records untouched when they merge and save, so no file format change was needed.
// Removals keep a small tombstone (deleted:true) so a removal made on one device
// reaches the other device when you import, newest change winning.
import * as store from './store.js';
import { assertEditable } from './mode.js';
import { nowISO, ytId } from './util.js';

const MAX_SIDE = 1200;
const recs = new Map();
const listeners = new Set();
const urlCache = new Map();

export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
// One listener failing must never undo the others, or the code that saved the change and is waiting for this call to return.
const emit = (game) => listeners.forEach((fn) => { try { fn(game); } catch (e) { console.error('A change listener failed:', e); } });
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export async function init() {
  const rows = await store.all('media');
  for (const [k, v] of Object.entries(rows)) recs.set(k, v);
}

// ---- reading ---------------------------------------------------------------
const active = (kind, game) => [...recs.values()]
  .filter((r) => r.kind === kind && r.game === game && !r.deleted)
  .sort((a, b) => (a.added_at < b.added_at ? -1 : 1));
export const photos = (game) => active('photo', game);
export const videos = (game) => active('video', game);
export const apps = (game) => active('app', game);

// ---- apps (1.50.0) -----------------------------------------------------------
/** What kind of link this is, from its address (you can still add any web address). */
export function appKindOf(url) {
  let h = '';
  try { h = new URL(url).hostname.replace(/^www\./, ''); } catch { return 'web'; }
  if (/boardgamearena\.com$/.test(h)) return 'bga';
  if (h === 'steamcommunity.com') return 'tts';
  if (/steampowered\.com$/.test(h)) return 'steam';
  if (h === 'apps.apple.com' || h === 'itunes.apple.com') return 'ios';
  if (h === 'play.google.com') return 'android';
  if (/tabletopia\.com$/.test(h)) return 'tabletopia';
  if (/videogamegeek\.com$/.test(h)) return 'vgg';
  if (/github\.(com|io)$/.test(h) || /gitlab\.com$/.test(h) || /itch\.io$/.test(h)) return 'fan';
  return 'web';
}
const normUrl = (u) => String(u || '').trim().replace(/^http:/, 'https:').replace(/\/+$/, '').toLowerCase();
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
// How you use it (1.51.0): play without the physical game, or use with it. Same rules as lookup._use() on the helper.
const DIGITAL_STRONG = /clone|implementation|digital (version|adaptation)|play(ed)? online|online (version|game)|ai opponent|vs\.? ai|multiplayer|single.?player/i;
const COMPANION = /scor(e|ing)|counter|\btrack|companion|helper|assistant|player ?aid|reference|gallery|timer|scenario|campaign|solver|database|\bdb\b|creator|generator|randomi[sz]er|viewer|rules? (reference|helper)|setup|calculator|journal|narrat|soundtrack|print/i;
export function guessUse(kind, text) {
  if (['bga', 'steam', 'tts', 'tabletopia', 'vgg'].includes(kind)) return 'digital';
  if (DIGITAL_STRONG.test(text || '')) return 'digital';
  return COMPANION.test(text || '') ? 'companion' : 'digital';
}
/** The use shown for a saved link: the one set (by Find apps or by you), else a guess from its name and note. */
export const useOf = (rec) => rec.use || guessUse(rec.app_kind, `${rec.title} ${rec.note || ''}`);

export async function setAppUse(rec, use) {
  assertEditable();
  const cur = recs.get(rec.key);
  if (!cur || cur.deleted || cur.use === use) return;
  const next = { ...cur, use, updated_at: nowISO() };
  recs.set(rec.key, next);
  await store.put('media', rec.key, next);
  emit(rec.game);
}
export const appRec = (game, url) => apps(game).find((r) => normUrl(r.url) === normUrl(url)) || null;

export const hasApp = (game, url) => apps(game).some((r) => normUrl(r.url) === normUrl(url));

export async function addApp(game, { url, title = '', note = '', kind = '', use = '' }) {
  assertEditable();
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw new Error('That does not look like a web address. Copy it from the browser’s address bar.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only web addresses (http or https) can be added.');
  if (hasApp(game, u.href)) throw new Error('That link is already on this game.');
  const key = `app:${game}:${hash(normUrl(u.href))}`;
  const rec = { key, kind: 'app', game, app_kind: kind || appKindOf(u.href), url: u.href, title: title.trim() || u.hostname.replace(/^www\./, ''),
    ...(note ? { note } : {}), ...(use ? { use } : {}), added_at: nowISO(), updated_at: nowISO() };
  recs.set(key, rec);
  await store.put('media', key, rec);
  emit(game);
  return rec;
}

export async function removeApp(rec) {
  assertEditable();
  const dead = { ...rec, deleted: true, updated_at: nowISO() };
  recs.set(rec.key, dead);
  await store.put('media', rec.key, dead);
  emit(rec.game);
  return async () => {
    const back = { ...rec, updated_at: nowISO() };
    recs.set(rec.key, back);
    await store.put('media', rec.key, back);
    emit(rec.game);
  };
}
export const isHidden = (game, hk) => !!recs.get(`hide:${game}:${hk}`)?.hidden;

export function summary() {
  let photosN = 0, videosN = 0, hidden = 0, covers = 0, placed = 0;
  for (const r of recs.values()) {
    if (r.kind === 'photo' && !r.deleted) photosN++;
    else if (r.kind === 'video' && !r.deleted) videosN++;
    else if (r.kind === 'cover' && !r.deleted) covers++;
    else if (r.kind === 'hide' && r.hidden) hidden++;
    else if (r.kind === 'place') placed++;
  }
  return { photos: photosN, videos: videosN, hidden, covers, placed, total: photosN + videosN + hidden + covers + placed };
}

/** Your choice for one YouTube video of a game (1.48.0, file format 1.12): true = show it on the How to play tab,
 *  false = Videos tab only, undefined = decided by its title. Kept as a "place" record, so it syncs and backs up. */
export const howtoChoice = (game, vid) => { const r = recs.get(`place:${game}:${vid}`); return r ? r.howto : undefined; };
export async function setHowto(game, vid, howto) {
  assertEditable();
  const key = `place:${game}:${vid}`;
  const rec = { key, kind: 'place', game, id: vid, howto: !!howto, updated_at: nowISO() };
  recs.set(key, rec);
  await store.put('media', key, rec);
  emit(game);
}

export async function photoUrl(rec) {
  if (urlCache.has(rec.key)) return urlCache.get(rec.key);
  const blob = await store.get('blobs', rec.key);
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  urlCache.set(rec.key, u);
  return u;
}
const dropUrl = (key) => { const u = urlCache.get(key); if (u) { URL.revokeObjectURL(u); urlCache.delete(key); } };

// ---- photos ----------------------------------------------------------------
/** Two accent colours from a tiny image: colourful pixels count more; one from the top half, one from the bottom. */
function palette({ data, width, height }) {
  const acc = [[0, 0, 0, 0], [0, 0, 0, 0]];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const wgt = Math.max(r, g, b) - Math.min(r, g, b) + 12;
      const a = acc[y < height / 2 ? 0 : 1];
      a[0] += r * wgt; a[1] += g * wgt; a[2] += b * wgt; a[3] += wgt;
    }
  }
  return acc.map(([r, g, b, n]) => {
    let c = [r / n, g / n, b / n];
    const m = Math.max(...c);
    if (m < 150) c = c.map((v) => v * (150 / Math.max(m, 1)));          // keep it bright enough to glow
    return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  });
}

async function shrink(file, maxSide = MAX_SIDE, wantPh = false) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { bmp = await createImageBitmap(file); }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const toBlob = (type, q) => new Promise((res) => canvas.toBlob(res, type, q));
  let blob = await toBlob('image/webp', 0.82);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', 0.86);   // Safari cannot encode WebP
  let ph, c1, c2;
  if (wantPh) {
    const s = 28 / Math.max(w, h);
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(w * s)); small.height = Math.max(1, Math.round(h * s));
    const sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(canvas, 0, 0, small.width, small.height);
    ph = small.toDataURL('image/jpeg', 0.6);
    [c1, c2] = palette(sctx.getImageData(0, 0, small.width, small.height));
  }
  return { blob, w, h, ph, c1, c2 };
}

// ---- your own box cover ----------------------------------------------------
// One per game. Anything larger than COVER_SIDE (the size of the built-in covers) is shrunk
// automatically; smaller images are kept as they are. A tiny blurred copy is kept as placeholder.
const COVER_SIDE = 600;
export const coverRec = (game) => { const r = recs.get(`cover:${game}`); return r && !r.deleted ? r : null; };
export const coverUrl = (game) => { const r = coverRec(game); return r ? photoUrl(r) : Promise.resolve(null); };

export async function setCover(game, file) {
  assertEditable();
  if (!file.type.startsWith('image/')) throw new Error('That is not an image file.');
  const { blob, w, h, ph, c1, c2 } = await shrink(file, COVER_SIDE, true);
  const key = `cover:${game}`;
  const rec = { key, kind: 'cover', game, w, h, ph, c1, c2, name: file.name || 'cover', updated_at: nowISO() };
  await store.put('blobs', key, blob);
  await store.put('media', key, rec);
  recs.set(key, rec);
  dropUrl(key);
  emit(game);
  return rec;
}

/** Go back to the built-in cover. Returns an undo function. */
export async function resetCover(game) {
  assertEditable();
  const rec = coverRec(game);
  if (!rec) return async () => {};
  const blob = await store.get('blobs', rec.key);
  const dead = { ...rec, deleted: true, updated_at: nowISO() };
  recs.set(rec.key, dead);
  await store.put('media', rec.key, dead);
  await store.del('blobs', rec.key);
  dropUrl(rec.key);
  emit(game);
  return async () => {
    if (blob) await store.put('blobs', rec.key, blob);
    const back = { ...rec, updated_at: nowISO() };
    recs.set(rec.key, back);
    await store.put('media', rec.key, back);
    dropUrl(rec.key);
    emit(game);
  };
}

/** Returns { added: [...records], failed: [names] }. */
export async function addPhotos(game, files, onProgress = () => {}) {
  assertEditable();
  const added = [], failed = [];
  let n = 0;
  for (const f of files) {
    try {
      if (!f.type.startsWith('image/')) throw new Error('not an image');
      const { blob, w, h } = await shrink(f);
      const id = uid();
      const key = `photo:${game}:${id}`;
      const rec = { key, kind: 'photo', game, id, w, h, name: f.name || 'photo', added_at: nowISO(), updated_at: nowISO() };
      await store.put('blobs', key, blob);
      await store.put('media', key, rec);
      recs.set(key, rec);
      added.push(rec);
    } catch { failed.push(f.name || 'file'); }
    onProgress(++n / files.length);
  }
  if (added.length) emit(game);
  return { added, failed };
}

/** Remove a photo. Returns an undo function (valid until the page closes). */
export async function removePhoto(rec) {
  assertEditable();
  const blob = await store.get('blobs', rec.key);
  const dead = { ...rec, deleted: true, updated_at: nowISO() };
  recs.set(rec.key, dead);
  await store.put('media', rec.key, dead);
  await store.del('blobs', rec.key);
  dropUrl(rec.key);
  emit(rec.game);
  return async () => {
    if (blob) await store.put('blobs', rec.key, blob);
    const back = { ...rec, updated_at: nowISO() };
    recs.set(rec.key, back);
    await store.put('media', rec.key, back);
    emit(rec.game);
  };
}

// ---- videos ----------------------------------------------------------------
export async function lookupYouTube(url) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3500);
    const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    const j = await r.json();
    return { title: j.title, channel: j.author_name };
  } catch { return null; }
}

/** Give a video already on a game its (estimated) publish date when a search finds it again and it has none yet. */
export async function notePublished(game, id, published) {
  const key = `video:${game}:${id}`, rec = recs.get(key);
  if (!published || !rec || rec.deleted || rec.published) return;
  const next = { ...rec, published, updated_at: nowISO() };
  recs.set(key, next);
  await store.put('media', key, next);
  emit(game);
}

// ---- video length (1.58.4): one record per YouTube video, `vmeta:<id>`, { secs }, from the search results or the helper ----
export const videoSecs = (id) => recs.get(`vmeta:${id}`)?.secs || 0;
/** found: { [youtubeId]: secs }. Only new or changed lengths are saved. `game` is re-drawn afterwards. */
export async function noteVideoSecs(game, found) {
  let n = 0;
  for (const [id, secs] of Object.entries(found || {})) {
    if (!secs || !/^[A-Za-z0-9_-]{11}$/.test(id) || videoSecs(id) === secs) continue;
    const key = `vmeta:${id}`;
    const rec = { key, kind: 'vmeta', id, secs, updated_at: nowISO() };
    recs.set(key, rec);
    await store.put('media', key, rec);
    n++;
  }
  if (n && game) emit(game);
  return n;
}

export const VIDEO_LIMIT = 50;                // 15 until 1.58.3, 30 until 1.67.0
/** Which found videos to add to a game (1.48.2): skip ones it shows now; add while the game has fewer than VIDEO_LIMIT
 *  videos; past that, still add one from any channel the game has no video from yet. Videos you removed or hid before
 *  can be found again (1.48.4, the owner's choice): removing is not a block list.
 *  existing: [{ id, channel }] of the videos the game shows now; found: [{ id, title, channel }] best first. */
export function pickNewVideos(game, existing, found) {
  const have = new Set(existing.map((v) => v.id));
  const chans = new Set(existing.map((v) => (v.channel || '').toLowerCase()).filter(Boolean));
  let count = existing.length;
  const out = [];
  for (const v of found) {
    if (have.has(v.id)) continue;
    const ch = (v.channel || '').toLowerCase();
    if (count >= VIDEO_LIMIT && chans.has(ch)) continue;           // full, and this channel is already here
    out.push(v); have.add(v.id); chans.add(ch); count++;
  }
  return out;
}

/** True if you removed this YouTube video from this game before (no longer used to block it since 1.48.4). */
export const videoRemoved = (game, id) => !!recs.get(`video:${game}:${id}`)?.deleted;

export async function addVideo(game, url, { title = '', channel = '', published = '' } = {}) {
  assertEditable();
  const id = ytId(url);
  if (!id) throw new Error('That does not look like a YouTube link. Copy the address from the video’s Share button.');
  const key = `video:${game}:${id}`;
  const prev = recs.get(key);
  if (prev && !prev.deleted) throw new Error('That video is already on this game.');
  const rec = {
    key, kind: 'video', game, id, url: `https://www.youtube.com/watch?v=${id}`,
    title: title || 'YouTube video', channel: channel || '', added_at: nowISO(), updated_at: nowISO(),
    ...(published ? { published } : {}),                           // estimated publish date from YouTube (1.49.0, file format 1.13)
  };
  recs.set(key, rec);
  await store.put('media', key, rec);
  emit(game);
  return rec;
}

export async function removeVideo(rec) {
  assertEditable();
  const dead = { ...rec, deleted: true, updated_at: nowISO() };
  recs.set(rec.key, dead);
  await store.put('media', rec.key, dead);
  emit(rec.game);
  return async () => {
    const back = { ...rec, updated_at: nowISO() };
    recs.set(rec.key, back);
    await store.put('media', rec.key, back);
    emit(rec.game);
  };
}

// ---- delete a game (1.49.4) --------------------------------------------------
/** Remove the photos, videos, cover and video placements you added to a game; picture bytes are deleted too.
 *  Returns an undo function (valid until the page closes). */
export async function purgeGame(game) {
  assertEditable();
  const gone = [];
  for (const r of [...recs.values()]) {
    if (r.game !== game || r.deleted || !['photo', 'video', 'cover', 'place', 'app'].includes(r.kind)) continue;
    const blob = r.kind === 'photo' || r.kind === 'cover' ? await store.get('blobs', r.key) : null;
    const dead = { ...r, deleted: true, updated_at: nowISO() };
    recs.set(r.key, dead);
    await store.put('media', r.key, dead);
    if (blob) { await store.del('blobs', r.key); dropUrl(r.key); }
    gone.push([r, blob]);
  }
  if (gone.length) emit(game);
  return async () => {
    for (const [r, blob] of gone) {
      if (blob) await store.put('blobs', r.key, blob);
      const back = { ...r, updated_at: nowISO() };
      recs.set(r.key, back);
      await store.put('media', r.key, back);
      dropUrl(r.key);
    }
    if (gone.length) emit(game);
  };
}

// ---- hide a built-in item for good ----------------------------------------
export async function hideBuiltIn(game, hk) {
  assertEditable();
  const key = `hide:${game}:${hk}`;
  const rec = { key, kind: 'hide', game, hk, hidden: true, updated_at: nowISO() };
  recs.set(key, rec);
  await store.put('media', key, rec);
  emit(game);
}

// ---- export / import -------------------------------------------------------
function b64ToBlob(b64, mime) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: mime });
}
const blobToB64 = (blob) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result).split(',')[1]);
  fr.onerror = () => rej(fr.error);
  fr.readAsDataURL(blob);
});

export async function buildExport(head) {
  const photosOut = {};
  for (const r of recs.values()) {
    if ((r.kind !== 'photo' && r.kind !== 'cover') || r.deleted) continue;
    const blob = await store.get('blobs', r.key);
    if (blob) photosOut[r.key] = { mime: blob.type || 'image/webp', data: await blobToB64(blob) };
  }
  return { ...head, file_type: 'media', min_app_version: '1.2.0', records: [...recs.values()], photos: photosOut };
}

/** Merge (newest change per item wins) or replace. Returns { applied, kept }. */
export async function importExport(obj, mode = 'merge') {
  let applied = 0, kept = 0;
  if (mode === 'replace') {
    await store.clear('media'); await store.clear('blobs');
    for (const k of [...urlCache.keys()]) dropUrl(k);
    recs.clear();
  }
  const games = new Set();
  for (const rec of obj.records || []) {
    if (!rec?.key || !rec.kind) continue;
    const mine = recs.get(rec.key);
    if (mine && (mine.updated_at || '') >= (rec.updated_at || '')) { kept++; continue; }
    if (rec.kind === 'photo' || rec.kind === 'cover') {
      if (rec.deleted) {
        await store.del('blobs', rec.key); dropUrl(rec.key);
      } else {
        const p = obj.photos?.[rec.key];
        if (!p) { kept++; continue; }           // no image bytes in the file, so nothing to show
        await store.put('blobs', rec.key, b64ToBlob(p.data, p.mime));
        dropUrl(rec.key);
      }
    }
    recs.set(rec.key, rec);
    await store.put('media', rec.key, rec);
    games.add(rec.game);
    applied++;
  }
  games.forEach(emit);
  return { applied, kept };
}
