// "Reset Hidden Shelf": make a full backup first (the same as "Export everything"), and only when that
// has finished and the person types RESET, wipe everything this app stored on the device.
import { $, el } from './util.js';
import * as store from './store.js';
import * as io from './io.js';

export const JUST_RESET = 'shelf.justReset';
const STORES = ['status', 'images', 'meta', 'media', 'blobs'];

/** Erase every record, image, video, cover and setting kept on this device. The app files themselves stay. */
export async function wipeAll() {
  try { await io.unlinkFolder(); } catch { /* no folder linked */ }           // first, so nothing is written back to it
  for (const s of STORES) await store.clear(s);
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('shelf.')) localStorage.removeItem(k);
    sessionStorage.setItem(JUST_RESET, '1');
  } catch { /* the browser blocked storage; there was nothing to remove */ }
}

/** The Reset window. `summary` is what is stored now, shown so the person sees what will go. */
export function openReset({ summary, onDone }) {
  const dlg = $('#resetAsk'), body = $('#resetAskBody');
  const close = () => dlg.close();
  const goes = [
    `${summary.statuses} status change${summary.statuses === 1 ? '' : 's'} (owned, sold, given away, wish, cull and ratings)`,
    'plays and box sizes',
    'games you added yourself',
    `${summary.photos} photo${summary.photos === 1 ? '' : 's'}, ${summary.videos} video${summary.videos === 1 ? '' : 's'} and ${summary.covers} changed box cover${summary.covers === 1 ? '' : 's'}`,
    'every game on the shelf with its details, box art and photos (the whole library on this device)',
    'your settings (view, sound, mode and the desktop folder link)',
  ];

  const step1 = (problem = '') => {
    body.replaceChildren(
      el('p', {}, 'This wipes this device clean, as if the app had just been installed. ', el('b', { text: 'First' }), ' it makes a full backup zip, the same as "Export everything". Nothing is erased unless that backup finishes and you then confirm.'),
      el('p', { class: 'muted', text: 'What will be erased:' }),
      el('ul', { class: 'resetlist' }, ...goes.map((t) => el('li', { text: t }))),
      el('p', { class: 'muted', text: 'What stays: the app itself, the backup zip, and any files already saved in a desktop folder. The shelf will then be empty: restore the backup zip to fill it again.' }),
      ...(problem ? [el('p', { class: 'bad', role: 'alert', text: problem })] : []),
      el('div', { class: 'btns' },
        el('button', { class: 'btn accent', type: 'button', text: problem ? 'Try the backup again' : 'Back up, then continue', onclick: backup }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: close })));
  };

  async function backup() {
    const msg = el('p', { class: 'muted', 'aria-live': 'polite', text: 'Packing your backup…' });
    body.replaceChildren(msg);
    let how;
    try { how = await io.exportAll((p) => { msg.textContent = `Packing your backup… ${Math.round(p * 100)}%`; }); } catch (e) { how = 'failed'; }
    if (!dlg.open) return;
    if (how === 'cancelled') return step1('The backup was not saved, so nothing has been erased.');
    if (how === 'failed') return step1('The backup could not be made, so nothing has been erased.');
    step2(how);
  }

  function step2(how) {
    const field = el('input', { type: 'text', class: 'resetword', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Type RESET to confirm', placeholder: 'RESET' });
    const go = el('button', { class: 'btn danger', type: 'button', text: 'Erase everything', disabled: true });
    field.addEventListener('input', () => { go.disabled = field.value.trim().toUpperCase() !== 'RESET'; });
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!go.disabled) go.click(); } });
    go.onclick = async () => {
      if (field.value.trim().toUpperCase() !== 'RESET') return;
      go.disabled = true; field.disabled = true;
      body.replaceChildren(el('p', { class: 'muted', text: 'Erasing…' }));
      try { await wipeAll(); } catch (e) {
        body.replaceChildren(el('p', { class: 'bad', role: 'alert', text: `Not everything could be erased (${e.message || 'unknown error'}). Close this and try again.` }), el('div', { class: 'btns' }, el('button', { class: 'btn ghost', type: 'button', text: 'Close', onclick: close })));
        return;
      }
      onDone?.();
      location.reload();
    };
    body.replaceChildren(
      el('p', { text: how === 'shared' ? 'Your backup was handed to the share sheet.' : 'Your backup zip was downloaded.' }),
      el('p', { text: 'Before you go on, check that the zip is saved somewhere safe. Nothing has been erased yet, and an erased shelf cannot be brought back without it.' }),
      el('label', { class: 'field' }, el('span', { class: 'lbl', text: 'Type RESET to erase everything' }), field),
      el('div', { class: 'btns' }, go, el('button', { class: 'btn ghost', type: 'button', text: 'Keep my shelf', onclick: close })));
    field.focus();
  }

  step1();
  if (!dlg.open) dlg.showModal();
}
