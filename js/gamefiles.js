// "My files" on a game's How to play tab (1.57.0): rulebooks, player aids, variants and campaigns you upload.
// The files are kept by the helper (serve.py) in its data folder, so every device sees the same ones.
import { el, toast } from './util.js';
import { editHeaders, noteResponse } from './editlock.js';

export const FILE_CATS = [['rulebook', 'Rulebook'], ['aid', 'Player aid'], ['variant', 'Variant'], ['campaign', 'Campaign']];
const CAT_LABEL = Object.fromEntries(FILE_CATS);
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';
const OK_EXT = /\.(pdf|jpe?g|png|webp)$/i;

export const fileUrl = (f) => `api/files/${encodeURIComponent(f.id)}`;
export const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function call(path, opts) {
  const r = noteResponse(await fetch(`api/${path}`, { cache: 'no-store', ...opts, headers: editHeaders(opts?.headers) }));   // the edit lock's pass (1.60.0)
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `That did not work (${r.status}).`);
  return j;
}
export const listFiles = (game) => call(game ? `files?game=${encodeURIComponent(game)}` : 'files');
export const uploadFile = (blob, q) => call(`files?${new URLSearchParams(q)}`, { method: 'POST', body: blob });
const change = (id, body) => call(`files/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** The section for game `g`. helper: the lookup helper runs; simple: view only. Fills itself once the list arrives. */
export function filesSection(g, { helper, simple }) {
  const sec = el('section', { class: 'd-section gfiles' }, el('h3', { text: 'My files' }));
  if (!helper) {
    if (simple) sec.hidden = true;
    else sec.append(el('p', { class: 'quiet', text: 'Rulebooks and other files you upload are kept by the helper, so they can be added and opened when Hidden Shelf runs with start.bat, run.bat or on your home server.' }));
    return sec;
  }
  const body = el('div', {}, el('p', { class: 'quiet', text: 'Loading…' }));
  sec.append(body);
  const msg = el('p', { class: 'form-msg', role: 'status' });
  const setMsg = (t, err = false) => { msg.textContent = t; msg.classList.toggle('err', err); };
  let editable = false;

  const paint = (files) => {
    if (!files.length && !editable) { sec.hidden = true; return; }
    sec.hidden = false;
    const groups = FILE_CATS.map(([cat, label]) => [label, files.filter((f) => f.cat === cat)]).filter(([, fs]) => fs.length);
    const rows = groups.map(([label, fs]) => el('div', { class: 'gf-group' }, el('p', { class: 'gf-cat', text: label }),
      ...fs.map((f) => el('div', { class: 'gf-row' },
        el('a', { class: 'gf-open', href: fileUrl(f), target: '_blank', rel: 'noopener noreferrer' },
          el('span', { class: 'gf-kind', text: f.type === 'application/pdf' ? 'PDF' : 'IMG' }),
          el('span', { class: 'gf-name', text: f.name }), el('small', { text: fmtSize(f.size) })),
        editable ? catPicker(f.cat, async (cat) => {
          try { paint((await change(f.id, { cat })).files.filter((x) => x.game === g.id)); toast(`Moved to ${CAT_LABEL[cat]}`); } catch (e) { setMsg(e.message, true); }
        }, `Category of ${f.name}`) : null,
        editable ? el('button', { class: 'btn ghost small', type: 'button', text: 'Remove', 'aria-label': `Remove ${f.name}`, onclick: async (e) => {
          if (!confirm(`Remove ${f.name}?\n\nThe file is deleted from the helper's folder for every device.`)) return;
          e.target.disabled = true;
          try { paint((await change(f.id, { delete: true })).files.filter((x) => x.game === g.id)); toast('File removed'); } catch (err) { e.target.disabled = false; setMsg(err.message, true); }
        } }) : null))));
    const parts = [...rows];
    if (!files.length) parts.push(el('p', { class: 'quiet', text: 'No files yet. Add the rulebook, a player aid, a variant or a campaign book.' }));
    if (editable) parts.push(uploader());
    body.replaceChildren(...parts);
  };

  const uploader = () => {
    let cat = 'rulebook';
    const input = el('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
    const pick = el('button', { class: 'btn ghost', type: 'button', text: 'Add files…', onclick: () => input.click() });
    input.addEventListener('change', async () => {
      const list = [...input.files]; input.value = '';
      if (!list.length) return;
      pick.disabled = true;
      let ok = 0;
      for (const [i, f] of list.entries()) {
        if (!OK_EXT.test(f.name)) { setMsg(`${f.name} is not a PDF, JPG, PNG or WebP file.`, true); continue; }
        setMsg(`Uploading ${list.length > 1 ? `${i + 1} of ${list.length}: ` : ''}${f.name} (${fmtSize(f.size)})…`);
        try { await uploadFile(f, { game: g.id, title: g.title, cat, name: f.name }); ok++; } catch (e) { setMsg(e.message, true); }
      }
      pick.disabled = false;
      if (ok) { setMsg(`Added ${ok} file${ok > 1 ? 's' : ''} as ${CAT_LABEL[cat]}.`); load(); }
    });
    return el('div', { class: 'gf-add' },
      el('label', { class: 'gf-as' }, el('span', { text: 'Add as' }), catPicker(cat, (v) => { cat = v; }, 'Category for new files')),
      pick, input, el('small', { class: 'quiet', text: 'PDF, JPG, PNG or WebP, up to 150 MB each.' }), msg);
  };

  const load = async () => {
    try { const r = await listFiles(g.id); editable = r.editable && !simple; paint(r.files); }
    catch (e) { if (simple) sec.hidden = true; else body.replaceChildren(el('p', { class: 'bad', text: `Could not read the files: ${e.message}` })); }
  };
  load();
  return sec;
}

function catPicker(value, onPick, label) {
  const s = el('select', { class: 'gf-sel', 'aria-label': label }, FILE_CATS.map(([v, t]) => el('option', { value: v, text: t, selected: v === value })));
  s.addEventListener('change', () => onPick(s.value));
  return s;
}
