// Simple or Advanced.
// Simple is view only: nothing can be changed by a stray tap, which matters most on a phone in a pocket
// or in a friend's hand. Advanced is everything the app can do. The choice is kept per device. Until
// someone picks, every device starts in Simple.
//
// Two layers keep Simple honest. The screens leave the editing controls out (html[data-mode] also lets
// CSS hide anything tagged data-edit), and the functions that write your data call assertEditable(),
// so a leftover shortcut or a half-finished gesture still cannot change anything.
const KEY = 'shelf.mode';
const listeners = new Set();

function stored() { try { const v = localStorage.getItem(KEY); return v === 'simple' || v === 'advanced' ? v : null; } catch { return null; } }

let cur = stored() || 'simple';
const paint = () => { document.documentElement.dataset.mode = cur; };
paint();

export const getMode = () => cur;
export const isSimple = () => cur === 'simple';
export const onMode = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function setMode(m) {
  if (m !== 'simple' && m !== 'advanced') return;
  try { localStorage.setItem(KEY, m); } catch { /* the choice just will not be remembered */ }
  if (m === cur) return;
  cur = m;
  paint();
  listeners.forEach((fn) => fn(cur));
}

export class ViewOnly extends Error {
  constructor() { super('The shelf is view only right now. Tap the lock at the top to allow editing.'); this.name = 'ViewOnly'; }
}
/** Call first in anything that changes your data. */
export function assertEditable() { if (cur === 'simple') throw new ViewOnly(); }
