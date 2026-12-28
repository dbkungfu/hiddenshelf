// "YouTube channels" tab in the menu (1.56.0): the channels whose videos are picked for a game. The list is kept by
// the helper (serve.py), so this needs the helper; adding and removing also needs editing to be allowed.
import { el, toast } from './util.js';
import { editHeaders, noteResponse } from './editlock.js';

const api = async (opts) => {
  const r = noteResponse(await fetch('api/channels', { cache: 'no-store', ...opts, headers: editHeaders(opts?.headers) }));   // the edit lock's pass (1.60.0)
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `That did not work (${r.status}).`);
  return j;
};

/** Fill `body` with the channel list. helper: the lookup helper is running; simple: the shelf is view only. */
export async function renderChannels(body, { helper, simple }) {
  const sec = el('section', { class: 'sec yt-chan' }, el('h3', { text: 'YouTube channels' }));
  body.replaceChildren(sec);
  if (!helper) {
    sec.append(el('p', { text: 'The channel list is kept by the helper, so it can only be seen and changed when Hidden Shelf runs with start.bat, run.bat or on your home server.' }));
    return;
  }
  const msg = el('p', { class: 'form-msg', role: 'status' });
  const setMsg = (t, err = false) => { msg.textContent = t; msg.classList.toggle('err', err); };
  const list = el('div', { class: 'yt-list' });
  const count = el('p', {});
  let editable = false;

  const paint = (rows) => {
    count.textContent = `Videos for a game are picked only from these ${rows.length} channels. A change applies to new searches: on a game you already have, use Find videos again on its Videos tab.`;
    const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    list.replaceChildren(...sorted.map((r) => el('div', { class: 'yt-row' },
      el('span', { class: 'yt-name' }, el('b', { text: r.name }), ' ',
        el('a', { href: `https://www.youtube.com/${r.handle}`, target: '_blank', rel: 'noopener noreferrer', text: r.handle })),
      editable ? el('button', { class: 'btn ghost small', type: 'button', text: 'Remove', 'aria-label': `Remove ${r.name}`, onclick: async (e) => {
        if (!confirm(`Remove ${r.name} (${r.handle}) from the channel list?\n\nVideos already on your games stay.`)) return;
        e.target.disabled = true;
        try { paint((await api({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ remove: r.handle }) })).channels); toast(`${r.name} removed`); }
        catch (err) { e.target.disabled = false; setMsg(err.message, true); }
      } }) : null)));
  };

  let data;
  try { data = await api(); } catch (err) { sec.append(el('p', { class: 'bad', text: `Could not read the channel list: ${err.message}` })); return; }
  editable = data.editable && !simple;
  sec.append(count);

  if (editable) {
    const q = el('input', { type: 'text', maxlength: 120, placeholder: '@handle or a YouTube channel link', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'YouTube channel' });
    const go = el('button', { class: 'btn accent', type: 'submit', text: 'Add channel' });
    const form = el('form', { class: 'wishform yt-add' }, el('div', { class: 'row-inline' }, q, go), msg);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = q.value.trim();
      if (!v) { setMsg('Type the channel\u2019s @handle first, like @WatchItPlayed.', true); q.focus(); return; }
      go.disabled = true; setMsg('Checking the channel on YouTube\u2026');
      try {
        const before = new Set(data.channels.map((r) => r.handle.toLowerCase()));
        data = await api({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ add: v }) });
        const added = data.channels.find((r) => !before.has(r.handle.toLowerCase()));
        paint(data.channels); q.value = ''; setMsg(added ? `Added ${added.name} (${added.handle}).` : 'Added.');
      } catch (err) { setMsg(err.message, true); }
      finally { go.disabled = false; }
    });
    sec.append(form);
  } else {
    sec.append(el('p', { class: 'quiet', text: simple
      ? 'To add or remove channels, allow editing first (the lock at the top).'
      : 'Channels can only be changed from the PC running Hidden Shelf, or from a device on your home network when it runs on your home server.' }));
  }
  sec.append(list);
  paint(data.channels);
}
