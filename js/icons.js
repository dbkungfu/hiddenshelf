// One set of line icons for the whole app, drawn on a 24 px grid and shared through an SVG sprite,
// so an icon costs a single <use> element wherever it appears (tiles included).
// Words stay beside the icons on a computer; on a phone only the icon shows, and pressing and holding
// anything marked with data-tip tells you its name.
// A meeple: round head, arms flung wide, two feet. Drawn as outline so it matches the other icons.
const MEEPLE = '<circle cx="12" cy="5.5" r="2.9"/><path d="M10 8.5L3.6 9.8 3 11.4l3.7 2.3-1.1 6.7h4.3L12 16.8l2.1 3.6h4.3l-1.1-6.7L21 11.4l-.6-1.6L14 8.5"/>';
const MEEPLE_S = (x, y) => `<g transform="translate(${x} ${y}) scale(.66)">${MEEPLE.replace(/<(circle|path)/g, '<$1 vector-effect="non-scaling-stroke"')}</g>`;

const ICONS = {
  // status
  owned: '<path d="M3.5 8L12 3.8 20.5 8v8.6L12 20.8 3.5 16.6z"/><path d="M3.5 8l8.5 4.2L20.5 8M12 12.2v8.6"/>',
  sold: '<path d="M3.6 3.6h7.6l9.2 9.2a1.5 1.5 0 0 1 0 2.1l-5.5 5.5a1.5 1.5 0 0 1-2.1 0L3.6 11.2z"/><circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none"/>',
  given_away: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8C9.6 8 7.6 6.8 7.6 5.3 7.6 3.4 10.6 3.6 12 8c1.4-4.4 4.4-4.6 4.4-2.7C16.4 6.8 14.4 8 12 8z"/>',
  wish: '<path d="M12 20.4s-7.6-4.5-7.6-10.2A4.2 4.2 0 0 1 12 7.7a4.2 4.2 0 0 1 7.6 2.5c0 5.7-7.6 10.2-7.6 10.2z"/>',
  all: '<path d="M12 4l8.2 4.2L12 12.4 3.8 8.2z"/><path d="M3.8 12.2L12 16.4l8.2-4.2M3.8 16.2L12 20.4l8.2-4.2"/>',
  // facts and filters
  solo: MEEPLE,
  players: MEEPLE_S(-1.7, 5) + MEEPLE_S(11.5, 5),
  coop: '<rect x="2.8" y="8" width="11.4" height="8" rx="4"/><rect x="9.8" y="8" width="11.4" height="8" rx="4"/>',
  clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7v5.2l3.2 2"/>',
  heavy: '<circle cx="12" cy="5.8" r="2.6"/><path d="M8 9.6h8l3.4 10.4H4.6z"/>',
  cull: '<circle cx="6" cy="6.8" r="2.6"/><circle cx="6" cy="17.2" r="2.6"/><path d="M8.2 8.4L20 17.6M8.2 15.6L20 6.4"/>',
  calendar: '<rect x="4" y="5.4" width="16" height="14.8" rx="2.6"/><path d="M4 10h16M8.4 3.4v4M15.6 3.4v4"/>',
  sort: '<path d="M8 5v14M8 19l-3-3M8 19l3-3M16 19V5M16 5l-3 3M16 5l3 3"/>',
  screen: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  home: '<path d="M3.8 11.2L12 4.2l8.2 7M6 9.6v10h4.4v-5.4h3.2v5.4H18v-10"/>',
  unseen: '<path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.7"/>',
  trophy: '<path d="M7 4h10v4.5c0 3.6-1.8 6-5 6s-5-2.4-5-6zM7 5.5H3.8c0 3.4 1.3 5 3.9 5.3M17 5.5h3.2c0 3.4-1.3 5-3.9 5.3M12 14.5V18M8 20.2h8M9.5 18h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  open: '<path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  view_flow: '<rect x="8" y="5" width="8" height="14" rx="1.6"/><path d="M4.5 8v8M19.5 8v8"/>',
  view_wall: '<rect x="4" y="4" width="7" height="7" rx="1.6"/><rect x="13" y="4" width="7" height="7" rx="1.6"/><rect x="4" y="13" width="7" height="7" rx="1.6"/><rect x="13" y="13" width="7" height="7" rx="1.6"/>',
  view_spines: '<path d="M3.5 20.5h17"/><rect x="5" y="5.5" width="3.8" height="15" rx=".9"/><rect x="10.4" y="9" width="3.6" height="11.5" rx=".9"/><rect x="15.6" y="6.4" width="3.6" height="14" rx=".9" transform="rotate(9 17.4 20.4)"/>',
  played: '<rect x="4" y="4" width="16" height="16" rx="3.6"/><circle cx="8.6" cy="8.6" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15.4" cy="15.4" r="1.3" fill="currentColor" stroke="none"/>',
  sound_on: '<path d="M4 9.5h3.6L12.6 5v14l-5-4.5H4z"/><path d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.6 7.6 0 0 1 0 10.8"/>',
  auto: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/><path d="M10 9.2v5.6l4.6-2.8z" fill="currentColor" stroke="none"/>',
  fs_on: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  fs_off: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
  sound_off: '<path d="M4 9.5h3.6L12.6 5v14l-5-4.5H4z"/><path d="M16.4 9.8l4.8 4.4M21.2 9.8l-4.8 4.4"/>',
  // a big old cinema camera: two film reels on top, the body, and the lens with its horn at the front
  cine_on: '<circle cx="7.4" cy="6.4" r="3.2"/><circle cx="14.6" cy="6.4" r="3.2"/><circle cx="7.4" cy="6.4" r=".8" fill="currentColor" stroke="none"/><circle cx="14.6" cy="6.4" r=".8" fill="currentColor" stroke="none"/><rect x="2.5" y="10.6" width="13" height="9" rx="1.6"/><path d="M15.5 13.4l6-2.4v8.2l-6-2.4"/><path d="M5.4 14.4h4.4"/>',
  cine_off: '<circle cx="7.4" cy="6.4" r="3.2"/><circle cx="14.6" cy="6.4" r="3.2"/><circle cx="7.4" cy="6.4" r=".8" fill="currentColor" stroke="none"/><circle cx="14.6" cy="6.4" r=".8" fill="currentColor" stroke="none"/><rect x="2.5" y="10.6" width="13" height="9" rx="1.6"/><path d="M15.5 13.4l6-2.4v8.2l-6-2.4"/><path d="M3 22L22 3"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.4"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2.4"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/>',
  star: '<path d="M12 3.7l2.55 5.35 5.85.8-4.25 4.1 1.05 5.85L12 17.05 6.8 19.8l1.05-5.85L3.6 9.85l5.85-.8z" stroke-linejoin="round"/>',
  tag: '<path d="M4 4h6.6l9 9a1.4 1.4 0 0 1 0 2l-4.6 4.6a1.4 1.4 0 0 1-2 0L4 10.6z"/>',
  // Apps tab (1.52.0): plain pictograms of how you play, not anyone's logo
  app_browser: '<rect x="3" y="4.5" width="18" height="15" rx="2.4"/><path d="M3 8.8h18"/><circle cx="5.9" cy="6.65" r="0.6" fill="currentColor" stroke="none"/><circle cx="8" cy="6.65" r="0.6" fill="currentColor" stroke="none"/><g transform="translate(7.4 9.9) scale(.38)">' + MEEPLE.replace(/<(circle|path)/g, '<$1 vector-effect="non-scaling-stroke"') + '</g>',
  app_gamepad: '<path d="M7 8h10a4.5 4.5 0 0 1 4.3 5.8l-1 3.4a2.4 2.4 0 0 1-4.1.9L14.4 16H9.6l-1.8 2.1a2.4 2.4 0 0 1-4.1-.9l-1-3.4A4.5 4.5 0 0 1 7 8z"/><path d="M7.6 10.6v3.4M5.9 12.3h3.4"/><circle cx="15.7" cy="11.4" r="0.9" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13.3" r="0.9" fill="currentColor" stroke="none"/>',
  app_phone: '<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.4"/><path d="M10.6 5.3h2.8"/><rect x="9" y="9.6" width="6" height="6" rx="1.3"/><circle cx="10.9" cy="11.5" r="0.6" fill="currentColor" stroke="none"/><circle cx="13.1" cy="13.7" r="0.6" fill="currentColor" stroke="none"/>',
  app_cube: '<path d="M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z"/><path d="M4.5 7.7L12 12l7.5-4.3M12 12v8.5"/><circle cx="12" cy="7.8" r="0.75" fill="currentColor" stroke="none"/><circle cx="8.2" cy="14.3" r="0.75" fill="currentColor" stroke="none"/><circle cx="15.8" cy="12.8" r="0.75" fill="currentColor" stroke="none"/><circle cx="15.8" cy="15.8" r="0.75" fill="currentColor" stroke="none"/>',
  app_table: '<path d="M6 7h12l3 11H3z"/><path d="M4.4 12.5h15.2M10 7l-1.2 11M14 7l1.2 11"/>',
  app_card: '<rect x="4" y="3.5" width="16" height="17" rx="2.4"/><path d="M8 8.2h8M8 12h8M8 15.8h5"/>',
  app_fan: '<path d="M7.6 7.2L3 12l4.6 4.8M16.4 7.2L21 12l-4.6 4.8"/><path d="M12 16.2s-3.2-1.9-3.2-4.3a1.75 1.75 0 0 1 3.2-1 1.75 1.75 0 0 1 3.2 1c0 2.4-3.2 4.3-3.2 4.3z"/>',
  app_link: '<path d="M10 14a3.5 3.5 0 0 0 5 0l3.5-3.5a3.5 3.5 0 0 0-5-5L12.2 7"/><path d="M14 10a3.5 3.5 0 0 0-5 0l-3.5 3.5a3.5 3.5 0 0 0 5 5l1.3-1.5"/>',
  grp_digital: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/><path d="M10.3 7.9v5.2l4.4-2.6z" fill="currentColor" stroke="none"/>',
  grp_companion: '<rect x="2.8" y="4.6" width="8" height="14.8" rx="1.8"/><path d="M5.6 7h2.4"/><rect x="13" y="9.2" width="8.2" height="8.2" rx="1.8"/><circle cx="15.4" cy="11.6" r="0.8" fill="currentColor" stroke="none"/><circle cx="18.8" cy="15" r="0.8" fill="currentColor" stroke="none"/>',
  conf_ok: '<path d="M5 12.6l4.2 4.2L19 7.2"/>',
  conf_q: '<path d="M9.3 9.2a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.8v.6"/><circle cx="12" cy="17.4" r="0.9" fill="currentColor" stroke="none"/>',
  swap: '<path d="M4.5 8.5h14l-3.2-3.2M19.5 15.5h-14l3.2 3.2"/>',
};

const NS = 'http://www.w3.org/2000/svg';

function mountSprite() {
  if (document.getElementById('iconSprite')) return;
  const s = document.createElementNS(NS, 'svg');
  s.id = 'iconSprite';
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('width', '0'); s.setAttribute('height', '0');
  s.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  s.innerHTML = Object.entries(ICONS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`).join('');
  document.body.prepend(s);
}
mountSprite();

/** A small SVG element showing one of the icons above. */
export function icon(name, cls = 'ic') {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(NS, 'use');
  u.setAttribute('href', `#i-${name}`);
  s.append(u);
  return s;
}
/** One fact in an info line: icon, short value, and a longer word that only shows on a computer. */
export function fact(name, text, { lab = '', tip = '', cls = '', extra = null } = {}) {
  const m = document.createElement('span');
  m.className = `m ${cls}`.trim();
  if (tip) m.setAttribute('data-tip', tip);
  const t = document.createElement('span');
  t.className = 't';
  t.append(document.createTextNode(text));
  if (lab) { const l = document.createElement('span'); l.className = text ? 'lab sp' : 'lab'; l.textContent = lab; t.append(l); }
  m.append(...(extra ? [extra] : [icon(name)]), t);
  return m;
}
export const hasIcon = (name) => name in ICONS;

// ---- names for icon-only things ---------------------------------------------------------------
// Hover on a computer, press and hold on a phone. Skipped while the word is visible beside the icon.
let tipEl = null, tipTimer = 0, suppressClick = false;
function hideTip() { clearTimeout(tipTimer); tipEl?.remove(); tipEl = null; }
function showTip(target) {
  const text = target.getAttribute('data-tip');
  if (!text) return false;
  const lab = target.querySelector('.lab');
  if (lab && lab.offsetParent !== null && getComputedStyle(lab).display !== 'none') return false;       // the word is already on screen
  hideTip();
  tipEl = document.createElement('div');
  tipEl.className = 'tip';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.textContent = text;
  document.body.append(tipEl);
  const r = target.getBoundingClientRect(), w = tipEl.offsetWidth;
  tipEl.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  const above = r.top > 56;
  tipEl.style.top = `${above ? r.top - tipEl.offsetHeight - 8 : r.bottom + 8}px`;
  return true;
}
document.addEventListener('pointerenter', (e) => {
  if (e.pointerType !== 'mouse') return;
  const t = e.target.closest?.('[data-tip]');
  if (!t) return;
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => showTip(t), 450);
}, true);
document.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && e.target.closest?.('[data-tip]')) hideTip(); }, true);
let downX = 0, downY = 0;
document.addEventListener('pointerdown', (e) => {
  hideTip();
  if (e.pointerType === 'mouse') return;
  const t = e.target.closest?.('[data-tip]');
  if (!t) return;
  downX = e.clientX; downY = e.clientY;
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => { if (showTip(t)) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 900); } }, 480);
}, true);
document.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' && !tipEl && Math.hypot(e.clientX - downX, e.clientY - downY) > 10) clearTimeout(tipTimer); }, true);
for (const ev of ['pointerup', 'pointercancel']) {
  document.addEventListener(ev, (e) => { if (e.pointerType !== 'mouse') { clearTimeout(tipTimer); setTimeout(hideTip, 1100); } }, true);
}
// the release that ends a press-and-hold must not also press the button
document.addEventListener('click', (e) => { if (suppressClick) { e.preventDefault(); e.stopPropagation(); suppressClick = false; } }, true);
document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('[data-tip]') && e.pointerType !== 'mouse' && tipEl) e.preventDefault(); }, true);
