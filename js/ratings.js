// Your own star rating, 1 to 5. This file has the small pieces the pages share: a row of stars to show, and the
// "How good is it?" window the quick-action ring opens. Storing the rating is status.js; the big tappable row on a
// game's page is in detail.js.
import { $, el, fill } from './util.js';
import { icon } from './icons.js';

export const RATING_WORDS = ['', 'Poor', 'Meh', 'Good', 'Great', 'Love it'];

/** Five small stars, the first n filled in. For reading only. */
export function miniStars(n) {
  return el('span', { class: 'ministars', 'aria-hidden': 'true' }, [1, 2, 3, 4, 5].map((i) => icon('star', `ic${i <= n ? ' on' : ''}`)));
}

/**
 * Opens the window. subject: the game's name or "3 games". current: the rating it has now (0 for none).
 * Resolves to 1 to 5, 0 for "no rating" (clear it), or null when the window was closed (do nothing).
 */
export function askRating(subject, current = 0) {
  const dlg = $('#rateAsk'), body = $('#rateAskBody');
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; resolve(v); } };          // answer at once; the "close" event can lag on a busy screen
    const done = (v) => { finish(v); dlg.close(); };
    const word = el('p', { class: 'rate-word', 'aria-live': 'polite', text: current ? `${current} of 5, ${RATING_WORDS[current]}` : 'Tap a star' });
    const btns = [1, 2, 3, 4, 5].map((n) => {
      const b = el('button', { type: 'button', class: `rate-star${n <= current ? ' on' : ''}`, 'aria-label': `${n} star${n > 1 ? 's' : ''}, ${RATING_WORDS[n]}`, onclick: () => done(n) }, icon('star', 'ic'));
      const preview = () => { btns.forEach((x, i) => x.classList.toggle('pv', i < n)); word.textContent = `${n} of 5, ${RATING_WORDS[n]}`; };
      b.addEventListener('mouseenter', preview); b.addEventListener('focus', preview);
      return b;
    });
    const row = el('div', { class: 'rate-stars', role: 'group', 'aria-label': 'Stars' }, ...btns);
    row.addEventListener('mouseleave', () => { btns.forEach((x) => x.classList.remove('pv')); word.textContent = current ? `${current} of 5, ${RATING_WORDS[current]}` : 'Tap a star'; });
    fill(body, el('p', { class: 'cwsub' }, subject), row, word,
      el('div', { class: 'btns' }, current ? el('button', { type: 'button', class: 'btn ghost', text: 'Clear my rating', onclick: () => done(0) }) : null));
    const onClose = () => {
      if (dlg.open) return;                       // a late "close" from an earlier question: not ours
      dlg.removeEventListener('close', onClose);
      finish(null);
    };
    dlg.addEventListener('close', onClose);
    dlg.showModal();
  });
}
