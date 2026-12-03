// "How to use": a short guide that also says what works where. Adding games needs the lookup helper (serve.py),
// which only runs on a PC, so a hosted copy or a phone is for viewing, rating and restoring a backup.
import { el } from './util.js';

const YES = 'Yes', NO = 'No';
const ROWS = [
  ['View the shelf, rate games, keep plays and status, mark Cull', YES, YES],
  ['Add your own photos and videos, change a cover', YES, YES],
  ['Sample games, Restore a backup, Export everything', YES, YES],
  ['Add a game: search BoardGameGeek or paste a link', YES, NO],
  ['Add from a BoardGameGeek collection (username or CSV)', YES, NO],
  ['Box cover, details and how-to videos found for you', YES, NO],
];

const STARS = [['1 to 2', '1 star'], ['3 to 4', '2 stars'], ['5 to 6', '3 stars'], ['7 to 8', '4 stars'], ['9 to 10', '5 stars']];
const PLACES = [
  ['Owned, For Trade, Want in Trade, Preordered', 'Owned'],
  ['Prev. Owned', 'Owned, on the Cull list'],
  ['Want to Play, Want to Buy, Wishlist', 'Wish list'],
];

function table() {
  const head = el('tr', {}, el('th', { scope: 'col', text: 'What you can do' }), el('th', { scope: 'col', text: 'On your PC (start.bat)' }), el('th', { scope: 'col', text: 'Hosted copy or phone' }));
  const cell = (v) => el('td', { class: v === YES ? 'how-yes' : 'how-no', text: v });
  return el('div', { class: 'how-scroll' }, el('table', { class: 'how-table' },
    el('thead', {}, head),
    el('tbody', {}, ROWS.map(([what, pc, other]) => el('tr', {}, el('th', { scope: 'row', text: what }), cell(pc), cell(other))))));
}

const kv = (rows) => el('dl', { class: 'kv how-kv' }, rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]));

/** `helper` is true when the lookup helper answered, so the first line can say which kind of copy this is. */
export function renderHowTo(body, { helper = false, onDone } = {}) {
  body.replaceChildren(
    el('p', { class: `how-state ${helper ? 'on' : 'off'}`, role: 'status', text: helper
      ? 'This copy is running with the lookup helper, so everything below works here.'
      : 'This copy has no lookup helper, so it cannot search BoardGameGeek. You can still view, rate and track your games, and restore a backup.' }),

    el('section', { class: 'sec' },
      el('h3', { text: 'Two ways to run it' }),
      table(),
      el('p', { text: 'BoardGameGeek does not let web pages read its data directly. A small helper program on your PC (serve.py) does the reading for the app, and a website or phone cannot run it. start.bat starts it for you. It needs Python, which is free from python.org.' })),

    el('section', { class: 'sec' },
      el('h3', { text: 'Getting started' }),
      el('ol', { class: 'how-steps' },
        el('li', { text: 'On your PC, double-click start.bat and leave the black window open. Hidden Shelf opens in your browser. Close the window to stop it.' }),
        el('li', { text: 'Fill the shelf: press the lock at the top to allow editing, then use Add a game. A blank shelf also offers Sample board games, or Restore a backup.' }),
        el('li', { text: 'Open a game to set its status, give it stars, log plays, and add photos or videos.' }),
        el('li', { text: 'Make a backup: the "..." button at the top, then Export everything. Keep the zip somewhere safe.' }),
        el('li', { text: 'To use the shelf on your phone or a hosted copy, open it there and choose Restore with that zip. Your games, covers, ratings and videos all come across. After that, changes made on the phone stay on the phone until you export again.' }))),

    el('section', { class: 'sec' },
      el('h3', { text: 'Add games from BoardGameGeek' }),
      el('p', { text: 'Start typing a name (from 3 letters) and pick the game, or paste its BoardGameGeek link. The details, box cover, a photo and how-to videos are fetched for you. Choose whether it goes on your shelf or the wish list.' }),
      el('p', { text: 'To bring in a whole collection, choose "Add from a BoardGameGeek collection". Type a username (the collection must be public), or choose the CSV you download from your collection page on BoardGameGeek with "Download board games: all". The CSV also carries your ratings and play counts. Games are added at once, and "Get covers and details" fetches the pictures afterwards.' }),
      el('p', { text: 'Your BoardGameGeek rating becomes stars like this:' }),
      kv(STARS),
      el('p', { style: 'margin-top:10px', text: 'The BoardGameGeek status decides where the game goes. Owned wins over Prev. Owned, which wins over the wish statuses:' }),
      kv(PLACES),
      el('p', { style: 'margin-top:10px', text: 'A game already on your shelf is not changed, except that a missing rating or play count is filled in.' })),

    el('section', { class: 'sec' },
      el('h3', { text: 'Backup, restore and reset' }),
      el('p', { text: 'Your shelf lives in this browser. Browsers can clear their data when space runs low, most often Safari on iPhone, so export now and then.' }),
      kv([
        ['Export everything', 'One zip with your games, covers, photos, videos, ratings and plays.'],
        ['Restore', 'Brings a zip back, by merging it with what is here or replacing it.'],
        ['Top Shelf export', 'A zip of cover images, ranked, for another app.'],
        ['Reset Hidden Shelf', 'Makes a backup first, then erases everything on this device.'],
      ])),

    el('div', { class: 'btns' }, el('button', { class: 'btn accent', type: 'button', text: 'Got it', onclick: onDone })));
}
