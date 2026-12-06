// "Why does it have to go?": the little window that asks for a reason when a game is put on the cull list.
// The reasons are meant to be funny, and every one of them is optional. Tap one and it is done.
import { $, el, fill } from './util.js';

export const REASONS = [
  "Ain't got no space",
  'Not my cup of tea',
  'Nobody will play it with me',
  'The rulebook is longer than my patience',
  'Takes longer than my dinner',
  'Too many tiny bits to lose',
  'The dice hate me',
  'Impulse buy at 2 a.m.',
  'A better game does the same job',
  'The app packs itself away',
  'It was a gift (thanks, but no)',
  'My wallet needs a hug',
  'Fell out of love with it',
];
export const REASON_MAX = 60;

/**
 * Asks why. subject: a game title, or "3 games". current: the reason already on the game, if any.
 * Resolves to the reason text, '' when skipped (cull it with no reason), or null when the window was closed (do nothing).
 */
export function askCullReason(subject, current = '') {
  const dlg = $('#cullWhy'), body = $('#cullWhyBody');
  return new Promise((resolve) => {
    // The answer is handed back the moment it is chosen. Waiting for the window's own "close" event instead can lag by seconds
    // while the browser is busy drawing the shelf behind it, and the change would seem not to happen.
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
    const done = (v) => { finish(v); dlg.close(); };
    const chip = (text) => el('button', { type: 'button', class: 'cwchip', 'aria-pressed': String(text === current), text, onclick: () => done(text) });
    const own = el('input', { type: 'text', maxlength: String(REASON_MAX), placeholder: 'In your own words', 'aria-label': 'Your own reason', autocomplete: 'off',
      value: current && !REASONS.includes(current) ? current : '' });
    const ownRow = el('form', { class: 'cwown', hidden: !(current && !REASONS.includes(current)) }, own,
      el('button', { type: 'submit', class: 'btn accent sm', text: 'Use this' }));
    ownRow.addEventListener('submit', (e) => { e.preventDefault(); const t = own.value.trim(); if (t) done(t.slice(0, REASON_MAX)); });
    const ownBtn = el('button', { type: 'button', class: 'cwchip write', 'aria-pressed': String(!ownRow.hidden), text: 'Write my own…',
      onclick: () => { ownRow.hidden = false; ownBtn.setAttribute('aria-pressed', 'true'); own.focus(); } });
    fill(body,
      el('p', { class: 'cwsub' }, subject),
      el('div', { class: 'cwchips', role: 'group', 'aria-label': 'Reasons' }, ...REASONS.map(chip), ownBtn),
      ownRow,
      el('div', { class: 'btns' }, el('button', { type: 'button', class: 'btn ghost', text: 'Skip, no reason', onclick: () => done('') })));
    const onClose = () => {
      if (dlg.open) return;                       // a late "close" from the previous question, while this one is already showing: not ours
      dlg.removeEventListener('close', onClose);
      finish(null);                               // closed with the X or Escape: nothing chosen
    };
    dlg.addEventListener('close', onClose);
    dlg.showModal();
  });
}
