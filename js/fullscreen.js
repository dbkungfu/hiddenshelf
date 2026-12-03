// Full screen (1.45.0): a header button and the F key switch it; on phones it is on by default.
// Browsers only allow full screen after a tap or key press, so "on by default" means: on a phone, the first tap
// anywhere on the page goes full screen (the tap still does what it was for). The choice is kept in
// localStorage 'shelf.fs' ('on' or 'off'). Leaving full screen with the phone's back gesture does not change
// the choice, but it is not forced back until the next visit. iPhones do not let web pages go full screen
// (only videos), so there the button is hidden and nothing happens.
const KEY = 'shelf.fs';
const root = document.documentElement;

export const supported = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
export const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
export const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const store = (v) => { try { localStorage.setItem(KEY, v); } catch { /* storage blocked */ } };
/** The person's choice: what they set, or on for phones and off elsewhere. */
export const wanted = () => (stored() ? stored() === 'on' : isPhone());

async function enter() {
  try {
    if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
    else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
  } catch { /* refused (no tap yet, or the browser said no) */ }
}
async function leave() {
  try {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  } catch { /* already out */ }
}

/** Switch full screen and remember the choice. */
export async function toggle() {
  if (isFull()) { store('off'); await leave(); } else { store('on'); await enter(); }
}

/** Wire it up: onChange is called whenever the page goes in or out of full screen. */
export function init(onChange = () => {}) {
  if (!supported()) return false;
  document.addEventListener('fullscreenchange', onChange);
  document.addEventListener('webkitfullscreenchange', onChange);
  if (wanted() && !isFull()) {
    // the first tap or key press of this visit is the earliest moment a browser allows it
    const go = () => { off(); if (wanted() && !isFull()) enter(); };
    const off = () => { document.removeEventListener('pointerup', go, true); document.removeEventListener('keydown', go, true); };
    document.addEventListener('pointerup', go, true);
    document.addEventListener('keydown', go, true);
  }
  return true;
}
