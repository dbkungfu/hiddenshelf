// "Send to client": move this shelf to another device (a client: phone, tablet, another computer) on the same
// home Wi-Fi without juggling files. The device with the shelf makes the same zip as "Export everything" and hands
// it to the server (the helper, serve.py: start-lan.bat on a PC, or a home server); the window shows a QR code with
// the address. The client opens that address, fetches the zip and the usual Restore window asks whether to merge
// or replace. The zip waits in the server's memory for 30 minutes. On a PC only the PC itself may hand one over;
// on a home server any device at home (the server checks). With server sync on (1.44.0) this is rarely needed.
import { $, el, fill, fmtBytes } from './util.js';
import { qrSvg } from './qr.js';
import * as io from './io.js';

/** True when this page is the server's own copy (localhost), not a client on the home network. */
export const onServer = () => ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);

const getJson = async (path, ms = 4000) => {
  const r = await fetch(`api/${path}`, { cache: 'no-store', signal: AbortSignal.timeout(ms) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `The helper answered ${r.status}.`);
  return j;
};

/** What the server is holding for a client, or null. */
export async function waiting() {
  try { const j = await getJson('handoff/info', 2500); return j.ready ? j : null; } catch { return null; }
}

/** Sending side: pack, hand over, show the QR code. */
export async function openSendToClient() {
  const dlg = $('#handoff'), body = $('#handoffBody');
  const close = () => dlg.close();
  const done = (label = 'Done') => el('div', { class: 'btns' }, el('button', { class: 'btn accent', type: 'button', text: label, onclick: close }));
  const say = (...kids) => fill(body, ...kids);
  say(el('p', { class: 'muted', text: 'Checking the helper…' }));
  if (!dlg.open) dlg.showModal();

  let lan;
  try { lan = await getJson('lan'); } catch {
    say(el('p', { text: 'The server is not running, so there is nothing for the client to connect to. On a PC, start start-lan.bat, then try again.' }), done('Close'));
    return;
  }
  if (!lan.lan) {
    say(el('p', { text: 'Other devices cannot reach this server yet: it only answers this computer.' }),
      el('ol', { class: 'handoff-steps' },
        el('li', { text: 'Close the black helper window.' }),
        el('li', { text: 'Double-click start-lan.bat (next to start.bat in the app folder). If Windows asks, allow Python on Private networks.' }),
        el('li', { text: 'Come back here and choose Send to client again.' })),
      done('Close'));
    return;
  }

  const msg = el('p', { class: 'muted', text: 'Packing your shelf…' });
  say(msg);
  let sent;
  try {
    const { blob, filename } = await io.buildAll((p) => { msg.textContent = `Packing your shelf… ${Math.round(p * 100)}%`; }, { files: false });   // game files stay with the helper, which the client uses too
    if (!dlg.open) return;                                       // closed while packing
    msg.textContent = `Handing it to the helper (${fmtBytes(blob.size)})…`;
    const r = await fetch(`api/handoff?name=${encodeURIComponent(filename)}`, { method: 'POST', body: blob, headers: { 'Content-Type': 'application/zip' } });
    sent = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(sent.error || `The helper answered ${r.status}.`);
  } catch (e) {
    say(el('p', { class: 'bad', role: 'alert', text: `That did not work: ${e.message || 'unknown error'}` }), done('Close'));
    return;
  }

  const urls = (lan.addresses || []).map((ip) => `http://${ip}:${lan.port}/#get-shelf`);
  const minutes = Math.round((sent.expires_in || 1800) / 60);
  if (!urls.length) {
    say(el('p', { text: `Your shelf is ready for the client (${fmtBytes(sent.bytes)}), but the server's network address could not be found. On the server, run ipconfig (Windows) or hostname -I (Linux) and look for the IPv4 address. On the client, open http://<that address>:${lan.port}/#get-shelf` }), done());
    return;
  }
  const qr = el('div', { class: 'handoff-qr' });
  qr.innerHTML = qrSvg(urls[0], { label: `QR code for ${urls[0]}` });
  say(
    el('div', { class: 'handoff-grid' },
      qr,
      el('div', {},
        el('ol', { class: 'handoff-steps' },
          el('li', { text: 'Put the client (phone, tablet or another computer) on the same Wi-Fi as the server.' }),
          el('li', { text: 'Point the client\'s camera at the code and open the link (or type the address below).' }),
          el('li', { text: 'The client asks whether to merge with what it has or replace it. Choose, and you are done.' })),
        el('p', { class: 'handoff-addr', text: urls[0].replace('/#get-shelf', '') }),
        urls.length > 1 ? el('p', { class: 'muted', text: `If that does not open, try: ${urls.slice(1).map((u) => u.replace('/#get-shelf', '')).join(', ')}` }) : null)),
    el('p', { class: 'muted', text: `Ready: ${fmtBytes(sent.bytes)}. It waits on the server for ${minutes} minutes or until the server stops, and anyone on this Wi-Fi could fetch it in that time. Send again later to refresh the client.` }),
    done());
}

/** Client side: fetch the waiting zip and hand it to the usual Restore window. Returns false when nothing waits. */
export async function getFromServer({ askImport, banner, toast }) {
  const info = await waiting();
  if (!info) { toast('Nothing is waiting on the PC. On the PC, open the menu, Backup and sync, and choose Send to phone.', 9000); return false; }
  banner(`Getting your shelf from the server (${fmtBytes(info.bytes)})…`, 0.05);
  try {
    const r = await fetch('api/handoff', { cache: 'no-store' });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `The helper answered ${r.status}.`);
    let blob;
    const total = Number(r.headers.get('Content-Length')) || info.bytes;
    if (r.body && total) {                                         // show progress while it downloads
      const reader = r.body.getReader(), parts = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        banner(`Getting your shelf from the server (${fmtBytes(got)} of ${fmtBytes(total)})…`, Math.min(0.98, got / total));
      }
      blob = new Blob(parts, { type: 'application/zip' });
    } else blob = await r.blob();
    banner(null);
    askImport([new File([blob], info.name || 'hidden-shelf.zip', { type: 'application/zip' })]);
    return true;
  } catch (e) { banner(null); throw e; }
}
