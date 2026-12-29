// Import / export of status files and image packs, plus the optional desktop folder link
// (File System Access API: Chrome and Edge on a computer only).
import * as store from './store.js';
import * as status from './status.js';
import * as images from './images.js';
import * as media from './media.js';
import * as library from './library.js';
import { makeZip, readZip } from './zip.js';
import { FILE_CATS, uploadFile } from './gamefiles.js';
import { waitingProgress, waitingTicks } from './toplists.js';
import { APP_VERSION, SCHEMA_VERSION } from './version.js';
import { checkCompat, nowISO, debounce } from './util.js';
import { assertEditable } from './mode.js';
import { editHeaders, noteResponse } from './editlock.js';

const STATUS_FILE = 'shelf-statuses.json';
const MEDIA_FILE = 'shelf-media.json';
let ctx = { index: null };                 // { games, header } set by main

export const setContext = (c) => { ctx = c; };

function deviceName() {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'device';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${br} on ${os}`;
}

function head(fileType) {
  return {
    file_type: fileType,
    schema_version: SCHEMA_VERSION,
    data_version: ctx.index?.header?.data_version || null,
    min_app_version: '1.0.0',
    generated_on: nowISO(),
    exported_from: { app_version: APP_VERSION, device: deviceName() },
  };
}

export function statusesObject() {
  return { ...head('statuses'), min_app_version: '1.4.0', statuses: status.all() };
}

const stamp = () => new Date().toISOString().slice(0, 10);
const vTag = () => `v${SCHEMA_VERSION.split('.')[0]}`;

export async function deliver(blob, filename) {
  try {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare?.({ files: [file] }) && /Android|iPhone|iPad/.test(navigator.userAgent)) {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    }
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled';
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return 'downloaded';
}

export async function exportStatuses() {
  const blob = new Blob([JSON.stringify(statusesObject(), null, 2)], { type: 'application/json' });
  const how = await deliver(blob, `statuses_${vTag()}_${stamp()}.json`);
  if (how !== 'cancelled') await store.put('meta', 'lastExport', nowISO());
  return how;
}

export async function exportPack(kind) {
  const pack = await images.buildPack(kind, ctx.index.games, head(kind === 'cover' ? 'cover_pack' : 'gallery_pack'));
  const blob = new Blob([JSON.stringify(pack)], { type: 'application/json' });
  return deliver(blob, `${kind === 'cover' ? 'covers' : 'gallery'}-pack_${vTag()}_${ctx.index.header.data_version}.json`);
}

export async function exportMedia() {
  const obj = await media.buildExport(head('media'));
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const how = await deliver(blob, `my-photos-and-videos_${vTag()}_${stamp()}.json`);
  if (how !== 'cancelled') await store.put('meta', 'lastExport', nowISO());
  return how;
}

/** One piece of the shelf for the server sync: 'statuses', 'library', 'media', 'covers' or 'gallery' (same formats as in a backup). */
export async function buildPart(part) {
  if (part === 'statuses') return statusesObject();
  if (part === 'library') return library.exportData(head('library'));
  if (part === 'media') return media.buildExport(head('media'));
  const kind = part === 'covers' ? 'cover' : 'gallery';
  const games = (await library.getIndex()).games;          // the stored list, not the one the page started with: a pull may have just added games
  return images.buildPack(kind, games, head(kind === 'cover' ? 'cover_pack' : 'gallery_pack'));
}

/** The full backup zip (what "Export everything" saves), without saving it: { blob, filename }. "Send to phone" uses it too. */
// ---- game files in a backup (1.57.0) -----------------------------------------
// The files live with the helper, so a backup asks it for the list and each file. In the zip they sit under
// game-files/<Game> [id]/<Category>/<name>, listed in game-files.json so a restore can put them back.
const CAT_LABEL = Object.fromEntries(FILE_CATS);
const zipSafe = (s, n = 60) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, n) || 'file';
const titleOf = (id) => ctx.index?.games?.find((g) => g.id === id)?.title || status.get(id)?.title || id;

async function gameFilesForZip(onProgress) {
  let list;
  try {
    const r = await fetch('api/files', { cache: 'no-store' });
    if (!r.ok || !(r.headers.get('Content-Type') || '').includes('json')) return [];    // no helper here: no game files
    list = (await r.json()).files || [];
  } catch { return []; }
  if (!list.length) return [];
  const out = [], entries = [], used = new Set();
  for (const [i, f] of list.entries()) {
    onProgress(i / list.length);
    const r = await fetch(`api/files/${encodeURIComponent(f.id)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Could not read the game file "${f.name}" from the helper, so the backup was stopped. Please try again.`);
    let zip = `game-files/${zipSafe(titleOf(f.game))} [${zipSafe(f.game, 40)}]/${CAT_LABEL[f.cat] || f.cat}/${zipSafe(f.name, 120)}`;
    const base = zip;
    for (let n = 2; used.has(zip); n++) zip = base.replace(/(\.[^./]+)?$/, (ext) => ` (${n})${ext}`);
    used.add(zip);
    out.push({ name: zip, data: new Uint8Array(await r.arrayBuffer()), store: true });      // PDFs and images are compressed already
    entries.push({ id: f.id, game: f.game, title: titleOf(f.game), cat: f.cat, name: f.name, type: f.type, size: f.size, added_at: f.added_at, zip });
  }
  return [{ name: 'game-files.json', data: JSON.stringify({ ...head('game_files'), min_app_version: '1.57.0', files: entries }, null, 1) }, ...out];
}

/** The YouTube channel list kept by the helper (1.58.0), or null where there is no helper. */
async function channelsForZip() {
  try {
    const r = await fetch('api/channels', { cache: 'no-store' });
    if (!r.ok || !(r.headers.get('Content-Type') || '').includes('json')) return null;
    const { channels } = await r.json();
    if (!channels?.length) return null;
    return { name: 'youtube-channels.json', data: JSON.stringify({ ...head('youtube_channels'), min_app_version: '1.58.0', channels }, null, 1) };
  } catch { return null; }
}

/** The Trophy Shelf kept by the helper (1.64.0): its lists, favourites, watched ticks, removed videos and added years. */
async function topsForZip() {
  try {
    const r = await fetch('api/toplists?export=1', { cache: 'no-store' });
    if (!r.ok || !(r.headers.get('Content-Type') || '').includes('json')) return null;
    const { backup } = await r.json();
    if (!backup || !Object.keys(backup.videos || {}).length) return null;
    const mine = waitingTicks();                                   // ticks from this device that the helper does not have yet
    backup.watched = [...new Set([...backup.watched.filter((i) => mine[i] !== 0), ...Object.keys(mine).filter((i) => mine[i] && backup.videos[i])])];
    backup.seen_at = { ...backup.seen_at, ...Object.fromEntries(Object.entries(mine).filter(([i, t]) => t > 1e9 && backup.videos[i])) };
    backup.progress = { ...backup.progress, ...Object.fromEntries(Object.entries(waitingProgress()).filter(([i]) => backup.videos[i])) };
    return { name: 'trophy-shelf.json', data: JSON.stringify({ ...head('trophy_shelf'), min_app_version: '1.64.0', ...backup }) };
  } catch { return null; }
}

export async function buildAll(onProgress = () => {}, { files: withFiles = true } = {}) {
  const files = [{ name: 'statuses.json', data: JSON.stringify(statusesObject(), null, 2) }];
  const lib = await library.exportData(head('library'));                       // the games themselves, so a blank app can be filled from this zip
  if (lib) files.push({ name: 'library.json', data: JSON.stringify(lib) });
  if (media.summary().total) files.push({ name: 'my-photos-and-videos.json', data: JSON.stringify(await media.buildExport(head('media'))) });
  for (const [i, kind] of ['cover', 'gallery'].entries()) {
    const c = images.coverage(kind, ctx.index.games);
    if (!c.have) continue;
    onProgress(0.2 + i * 0.35);
    const pack = await images.buildPack(kind, ctx.index.games, head(kind === 'cover' ? 'cover_pack' : 'gallery_pack'));
    files.push({ name: `${kind === 'cover' ? 'covers' : 'gallery'}.pack.json`, data: JSON.stringify(pack) });
  }
  if (withFiles) files.push(...await gameFilesForZip((p) => onProgress(0.7 + p * 0.2)));    // rulebooks and other game files (1.57.0)
  if (withFiles) { const ch = await channelsForZip(); if (ch) files.push(ch); }               // the YouTube channel list (1.58.0)
  if (withFiles) { const tp = await topsForZip(); if (tp) files.push(tp); }                   // the Trophy Shelf (1.64.0)
  onProgress(0.9);
  const blob = await makeZip(files);
  return { blob, filename: `hidden-shelf_${vTag()}_${stamp()}.zip` };
}

export async function exportAll(onProgress = () => {}) {
  const { blob, filename } = await buildAll(onProgress);
  const how = await deliver(blob, filename);
  if (how !== 'cancelled') await store.put('meta', 'lastExport', nowISO());
  return how;
}

/**
 * Import is two steps so the person can choose before anything changes:
 *   1. readImport(files)  opens the .zip (or loose .json files) and describes what is inside;
 *   2. applyImport(read, mode)  merges (newest change wins) or replaces, and returns report lines.
 */
export async function readImport(fileList) {
  const items = [], problems = [];
  const queue = [];
  for (const f of fileList) {
    try {
      if (/\.zip$/i.test(f.name)) {
        const all = await readZip(await f.arrayBuffer());
        const blobs = new Map(all.filter((e) => e.name.startsWith('game-files/')).map((e) => [e.name, e]));   // game files (1.57.0)
        for (const e of all) if (/\.json$/i.test(e.name) && !e.name.startsWith('game-files/')) queue.push({ name: `${f.name}/${e.name}`, read: () => e.text(), blobs });
      } else {
        queue.push({ name: f.name, read: () => f.text() });
      }
    } catch (e) {
      problems.push({ name: f.name, message: e.message || 'Could not open this file.' });
    }
  }
  for (const q of queue) {
    try {
      const data = JSON.parse(await q.read());
      const c = checkCompat(data);
      if (!c.ok) { problems.push({ name: q.name, message: c.message }); continue; }
      if (data.file_type === 'collection' || data.file_type === 'index') { problems.push({ name: q.name, message: 'Game data comes with the app, so it was skipped. To update it, update the app.' }); continue; }
      if (!['statuses', 'media', 'cover_pack', 'gallery_pack', 'library', 'game_files', 'youtube_channels', 'trophy_shelf'].includes(data.file_type)) { problems.push({ name: q.name, message: `Unknown file type "${data.file_type}".` }); continue; }
      items.push({ name: q.name, data, note: c.level === 'note' ? c.message : '', blobs: q.blobs });
    } catch (e) {
      problems.push({ name: q.name, message: e.message || 'Could not read this file.' });
    }
  }
  // what is inside, in words
  const sum = { statuses: 0, wishes: 0, photos: 0, videos: 0, covers: 0, hidden: 0, packCovers: 0, packPhotos: 0, notes: [], dataVersions: [] };
  for (const it of items) {
    const d = it.data;
    if (it.note) sum.notes.push(it.note);
    if (d.file_type === 'statuses') {
      for (const [id, r] of Object.entries(d.statuses || {})) {
        if (id.startsWith('wish:')) { if (!r.deleted) sum.wishes++; } else sum.statuses++;
      }
    } else if (d.file_type === 'media') {
      for (const r of d.records || []) {
        if (r.deleted) continue;
        if (r.kind === 'photo') sum.photos++; else if (r.kind === 'video') sum.videos++; else if (r.kind === 'cover') sum.covers++; else if (r.kind === 'hide' && r.hidden) sum.hidden++;
      }
    } else if (d.file_type === 'library') sum.games = (d.index?.games || []).length;
    else if (d.file_type === 'cover_pack') sum.packCovers = Object.keys(d.images || {}).length;
    else if (d.file_type === 'gallery_pack') sum.packPhotos = Object.keys(d.images || {}).length;
    else if (d.file_type === 'game_files') sum.gameFiles = (d.files || []).length;
    else if (d.file_type === 'youtube_channels') sum.channels = (d.channels || []).length;
    else if (d.file_type === 'trophy_shelf') { sum.topLists = Object.keys(d.videos || {}).length; sum.topFavs = (d.favs || []).length; }
  }
  return { items, problems, sum };
}

export function describeImport(sum) {
  const bits = [];
  if (sum.games) bits.push(`${sum.games} games with their details`);
  if (sum.statuses) bits.push(`${sum.statuses} status change${sum.statuses > 1 ? 's' : ''}`);
  if (sum.wishes) bits.push(`${sum.wishes} wish game${sum.wishes > 1 ? 's' : ''} you added`);
  if (sum.photos) bits.push(`${sum.photos} of your photos`);
  if (sum.videos) bits.push(`${sum.videos} of your videos`);
  if (sum.covers) bits.push(`${sum.covers} custom cover${sum.covers > 1 ? 's' : ''}`);
  if (sum.hidden) bits.push(`${sum.hidden} hidden item${sum.hidden > 1 ? 's' : ''}`);
  if (sum.packCovers) bits.push(`${sum.packCovers} game covers`);
  if (sum.packPhotos) bits.push(`${sum.packPhotos} game photos`);
  if (sum.channels) bits.push(`${sum.channels} YouTube channel${sum.channels > 1 ? 's' : ''}`);
  if (sum.topLists) bits.push(`the Trophy Shelf (${sum.topLists} videos${sum.topFavs ? `, ${sum.topFavs} in your favourites` : ''})`);
  if (sum.gameFiles) bits.push(`${sum.gameFiles} game file${sum.gameFiles > 1 ? 's' : ''} (rulebooks and others)`);
  return bits;
}

/** mode: 'merge' (newest change wins) or 'replace' (what is in the file replaces what is here). */
export async function applyImport(read, mode = 'merge', onProgress = () => {}, { trusted = false } = {}) {
  if (!trusted) assertEditable();                  // trusted: the server sync, which also runs in view-only mode
  const report = read.problems.map((p) => ({ name: p.name, ok: false, message: p.message }));
  for (const { name, data, note, blobs } of read.items) {
    try {
      const n = note ? ` ${note}` : '';
      if (data.file_type === 'youtube_channels') {                  // the YouTube channel list back to the helper (1.58.0)
        const r = noteResponse(await fetch('api/channels', { method: 'POST', headers: editHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ restore: data.channels || [] }) }));
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(r.status === 404 || r.status === 405 || r.status === 501 ? 'The YouTube channel list can only be restored where the helper runs (start.bat, run.bat or your home server).' : (j.error || `Could not restore the YouTube channels (${r.status}).`));
        report.push({ name, ok: true, message: `${j.added} YouTube channel${j.added === 1 ? '' : 's'} added back${j.added < (data.channels || []).length ? `, ${(data.channels || []).length - j.added} already on the list` : ''}. Channels on the list but not in the backup are kept.${n}` });
        continue;
      }
      if (data.file_type === 'trophy_shelf') {                      // the Trophy Shelf back to the helper (1.64.0)
        const { scanned_at, years, hidden, favs, watched, videos, seen_at, progress } = data;
        const r = noteResponse(await fetch('api/toplists', { method: 'POST', headers: editHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ restore: { scanned_at, years, hidden, favs, watched, videos, seen_at, progress } }) }));
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !('lists' in j)) throw new Error([400, 404, 405, 501].includes(r.status) ? 'The Trophy Shelf can only be restored where an up-to-date helper runs (start.bat, run.bat or your home server).' : (j.error || `Could not restore the Trophy Shelf (${r.status}).`));
        const had = Object.keys(videos || {}).length - j.lists;
        report.push({ name, ok: true, message: `Trophy Shelf: ${j.lists} video${j.lists === 1 ? '' : 's'}, ${j.favs} favourite${j.favs === 1 ? '' : 's'} and ${j.watched} watched tick${j.watched === 1 ? '' : 's'} added back${had ? `, ${had} videos already there` : ''}. What was on it already is kept.${n}` });
        continue;
      }
      if (data.file_type === 'game_files') {                        // put the files back with the helper (1.57.0)
        let added = 0, had = 0;
        const failed = [];
        for (const [i, f] of (data.files || []).entries()) {
          onProgress(i / data.files.length);
          const e = blobs?.get(f.zip);
          if (!e) { failed.push(f.name); continue; }
          try {
            const r = await uploadFile(new Blob([await e.bytes()], { type: f.type }), { game: f.game, title: f.title || titleOf(f.game), cat: f.cat, name: f.name, id: f.id, added_at: f.added_at || '' });
            if (r.existed) had++; else added++;
          } catch (err) {
            if (/\(404\)|\(405\)|\(501\)/.test(err.message)) throw new Error('Game files can only be restored where the helper runs (start.bat, run.bat or your home server).');
            failed.push(f.name);
          }
        }
        report.push({ name, ok: !failed.length, message: `${added} game file${added === 1 ? '' : 's'} restored${had ? `, ${had} already there` : ''}.${failed.length ? ` Not restored: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}.` : ''}${mode === 'replace' ? ' Game files are only ever added by a restore; files already there are kept.' : ''}${n}` });
        continue;
      }
      if (data.file_type === 'statuses') {
        const r = await status.importRecords(data.statuses, mode);
        report.push({ name, ok: true, message: mode === 'replace'
          ? `Replaced with ${r.applied} status changes.${n}`
          : `${r.applied} status changes applied, ${r.kept} kept because yours were newer.${n}` });
      } else if (data.file_type === 'library') {
        const r = await library.importLibrary(data, mode);
        report.push({ name, ok: true, message: `${r.count} games in the library now.${n} The app reloads when you press Done.` });
      } else if (data.file_type === 'media') {
        const r = await media.importExport(data, mode);
        report.push({ name, ok: true, message: mode === 'replace'
          ? `Replaced with ${r.applied} photo, video and cover records.${n}`
          : `${r.applied} photo, video and removal changes applied, ${r.kept} kept because yours were newer.${n}` });
      } else {
        const r = await images.importPack(data, onProgress);
        let msg = `${r.count} ${r.kind === 'cover' ? 'covers' : 'gallery photos'} restored.${n}`;
        if (ctx.index?.header?.data_version && ctx.index.header.data_version !== 'none' && data.data_version && data.data_version !== ctx.index.header.data_version) {
          msg += ` This pack was built for data ${data.data_version}; the app has ${ctx.index.header.data_version}, so a few images may be missing.`;
        }
        report.push({ name, ok: true, message: msg });
      }
    } catch (e) {
      report.push({ name, ok: false, message: e.message || 'Could not apply this file.' });
    }
  }
  return report;
}

/** One step, kept for scripts: read then apply. */
export async function importFiles(fileList, { mode = 'merge', onProgress = () => {} } = {}) {
  return applyImport(await readImport(fileList), mode, onProgress);
}

// ---- desktop folder link ---------------------------------------------------
export const folderSupported = typeof window.showDirectoryPicker === 'function';
let handle = null;
export const folderName = () => handle?.name || null;
export let folderState = 'none'; // none | needs-permission | linked

async function perm(h, ask) {
  const opts = { mode: 'readwrite' };
  if ((await h.queryPermission(opts)) === 'granted') return true;
  if (ask && (await h.requestPermission(opts)) === 'granted') return true;
  return false;
}

export async function initFolder() {
  if (!folderSupported) return folderState;
  handle = (await store.get('meta', 'folder')) || null;
  if (!handle) { folderState = 'none'; return folderState; }
  try { folderState = (await perm(handle, false)) ? 'linked' : 'needs-permission'; } catch { folderState = 'needs-permission'; }
  if (folderState === 'linked') await readFolder();
  return folderState;
}

export async function linkFolder() {
  assertEditable();
  handle = await window.showDirectoryPicker({ id: 'boardgameshelf', mode: 'readwrite' });
  await store.put('meta', 'folder', handle);
  folderState = 'linked';
  await readFolder();
  await writeFolderNow();
  await writeFolderMediaNow();
  return folderState;
}

export async function reconnectFolder() {
  if (!handle) return folderState;
  folderState = (await perm(handle, true)) ? 'linked' : 'needs-permission';
  if (folderState === 'linked') { await readFolder(); await writeFolderNow(); await writeFolderMediaNow(); }
  return folderState;
}

export async function unlinkFolder() {
  assertEditable();
  handle = null; folderState = 'none';
  await store.del('meta', 'folder');
}

async function readFolder() {
  try {
    const fh = await handle.getFileHandle(STATUS_FILE);
    const data = JSON.parse(await (await fh.getFile()).text());
    if (checkCompat(data).ok && data.file_type === 'statuses') await status.importRecords(data.statuses, 'merge');
  } catch { /* no file yet */ }
  try {
    const mh = await handle.getFileHandle(MEDIA_FILE);
    const mdata = JSON.parse(await (await mh.getFile()).text());
    if (checkCompat(mdata).ok && mdata.file_type === 'media') await media.importExport(mdata, 'merge');
  } catch { /* no file yet */ }
}

export async function writeFolderMediaNow() {
  if (folderState !== 'linked' || !handle || !media.summary().total) return false;
  try {
    const fh = await handle.getFileHandle(MEDIA_FILE, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(await media.buildExport(head('media'))));
    await w.close();
    return true;
  } catch {
    folderState = 'needs-permission';
    return false;
  }
}
export const writeFolderMediaSoon = debounce(() => { writeFolderMediaNow(); }, 8000);

export async function writeFolderNow() {
  if (folderState !== 'linked' || !handle) return false;
  try {
    const fh = await handle.getFileHandle(STATUS_FILE, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(statusesObject(), null, 2));
    await w.close();
    await store.put('meta', 'lastExport', nowISO());
    return true;
  } catch {
    folderState = 'needs-permission';
    return false;
  }
}
export const writeFolderSoon = debounce(() => { writeFolderNow(); }, 1500);
