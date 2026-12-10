// The game library: the list of games and everything known about them (the "index" and the "collection").
// The app ships with no games. The library lives on the device (IndexedDB): it is empty until the sample
// shelf or a backup is imported, and "Reset Hidden Shelf" empties it again.
import * as store from './store.js';
import * as images from './images.js';
import * as status from './status.js';
import * as media from './media.js';
import { SCHEMA_VERSION } from './version.js';

let local = null;

const emptyIndex = () => ({ file_type: 'index', schema_version: SCHEMA_VERSION, data_version: 'none', min_app_version: '1.0.0', generated_on: '', games: [], preferred_youtube_channels: [] });
const emptyColl = () => ({ file_type: 'collection', schema_version: SCHEMA_VERSION, data_version: 'none', min_app_version: '1.0.0', generated_on: '', games: [], preferred_youtube_channels: [] });

/** Read what this device holds. Call once at start, after the store is ready. */
export async function init() { local = (await store.get('meta', 'library')) || null; }
/** 'device' when games are stored here, 'empty' when there are none. */
export const source = () => (local ? 'device' : 'empty');

export const getIndex = () => Promise.resolve(local ? local.index : emptyIndex());
export const getCollection = () => Promise.resolve(local ? local.collection : emptyColl());

/** The small sample shelf that comes with the app (sample/): 23 games: ten Owned (rated 3 to 5 stars), 3 more Owned on the cull list, 3 Sold, 3 Given away and 4 on the Wishlist. Resolves when it is stored. */
export async function loadSample(onProgress = () => {}) {
  const get = async (f) => {
    const r = await fetch(`sample/${f}`);
    if (!r.ok) throw new Error(`Could not load the sample (${f}: ${r.status}).`);
    return r.json();
  };
  onProgress('Loading the sample games…', 0.1);
  const lib = await get('library.json');
  await importLibrary(lib, 'replace');
  onProgress('Adding the ratings…', 0.2);
  await status.importRecords((await get('statuses.json')).statuses, 'replace');          // Owned (some on the cull list), Sold, Given away and Wishlist games, with ratings
  onProgress('Loading box covers…', 0.4);
  await images.importPack(await get('covers.pack.json'));       // covers only: the BGG photo on a game page is shown straight from BGG (1.46.2)
  onProgress('Adding app links…', 0.9);
  try { await media.importExport(await get('media.json'), 'merge'); } catch { /* an older sample without app links */ }   // Apps tab links (1.51.2)
  onProgress('Done', 1);
  return { count: lib.index.games.length };
}

/** Everything needed to rebuild this library on another device (the "library.json" in a backup). */
export async function exportData(head) {
  const [index, collection] = await Promise.all([getIndex(), getCollection()]);
  if (!index.games.length) return null;
  return { ...head, file_type: 'library', min_app_version: '1.33.0', index, collection };
}

const byId = (rows) => new Map((rows || []).map((g) => [g.id, g]));

/** Put the games of a backup on this device. merge: add to what is here (the file wins for the same game). replace: only the file. */
export async function importLibrary(data, mode = 'merge') {
  const idx = data.index, col = data.collection;
  if (!idx?.games || !col?.games) throw new Error('This library file is incomplete.');
  let games = idx.games, details = col.games;
  if (mode !== 'replace') {
    const [ci, cc] = await Promise.all([getIndex(), getCollection()]);
    const gi = byId(ci.games), gc = byId(cc.games);
    for (const g of idx.games) gi.set(g.id, g);
    for (const g of col.games) gc.set(g.id, g);
    games = [...gi.values()]; details = [...gc.values()];
  }
  const next = { index: { ...idx, games }, collection: { ...col, games: details } };
  await store.put('meta', 'library', next);
  local = next;
  return { count: games.length, added: idx.games.length };
}
