// Genuine, bootleg or print-and-play (1.59.0): a worn rubber stamp on the game page's cover, inked in one colour,
// with words around the rim and the kind across a band in the middle. Drawn as SVG; the worn look is an SVG filter.
export const COPY_KINDS = {
  genuine: { word: 'GENUINE', top: 'ORIGINAL PUBLISHER', bottom: 'AUTHENTIC COPY', ink: '#2c5a3a', label: 'Genuine' },
  bootleg: { word: 'BOOTLEG', top: 'UNOFFICIAL COPY', bottom: 'NOT FROM PUBLISHER', ink: '#b3263f', label: 'Bootleg' },
  pnp: { word: 'PRINT & PLAY', top: 'HOMEMADE BUILD', bottom: 'PRINTED AT HOME', ink: '#24489a', label: 'Print & play' },
};

const NS = 'http://www.w3.org/2000/svg';
let n = 0;
const mk = (tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };

/** The stamp for kind 'genuine' | 'bootleg' | 'pnp' as an <svg>. */
export function copyStamp(kind) {
  const k = COPY_KINDS[kind] || COPY_KINDS.genuine;
  const id = `cs${++n}`;
  const svg = mk('svg', { viewBox: '0 0 200 200', class: `copy-stamp k-${kind}`, role: 'img', 'aria-label': `${k.label} copy` });
  svg.style.setProperty('--ink', k.ink);
  const defs = mk('defs');
  // worn ink: speckles knocked out of the print, and slightly rough edges
  const f = mk('filter', { id: `${id}w`, x: '-5%', y: '-5%', width: '110%', height: '110%' });
  f.append(
    mk('feTurbulence', { type: 'fractalNoise', baseFrequency: '1.1', numOctaves: '3', seed: String(7 + n % 5), result: 'noise' }),
    mk('feColorMatrix', { in: 'noise', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -5 4.4', result: 'holes' }),
    mk('feComposite', { in: 'SourceGraphic', in2: 'holes', operator: 'in', result: 'worn' }),
    mk('feTurbulence', { type: 'turbulence', baseFrequency: '0.04', numOctaves: '1', seed: '3', result: 'warp' }),
    mk('feDisplacementMap', { in: 'worn', in2: 'warp', scale: '1.2' }));
  defs.append(f,
    mk('path', { id: `${id}t`, d: 'M 32 100 A 68 68 0 0 1 168 100' }),          // top rim, left to right
    mk('path', { id: `${id}b`, d: 'M 26 100 A 74 74 0 0 0 174 100' }));        // bottom rim, left to right
  svg.append(defs);
  const g = mk('g', { filter: `url(#${id}w)`, fill: 'currentColor', stroke: 'currentColor' });
  svg.append(mk('circle', { cx: 100, cy: 100, r: 97, class: 'cs-paper' }));   // a pale wash so the ink reads on dark box art
  g.append(
    mk('circle', { cx: 100, cy: 100, r: 94, fill: 'none', 'stroke-width': 3.5 }),
    mk('circle', { cx: 100, cy: 100, r: 84, fill: 'none', 'stroke-width': 2.6 }),
    mk('path', { d: 'M 49.2 79 A 55 55 0 0 1 150.8 79', fill: 'none', 'stroke-width': 2.2 }),     // the inner ring stops at the band
    mk('path', { d: 'M 49.2 121 A 55 55 0 0 0 150.8 121', fill: 'none', 'stroke-width': 2.2 }));
  const rim = (path, text) => { const t = mk('text', { class: 'cs-rim', stroke: 'none', 'text-anchor': 'middle' }); const tp = mk('textPath', { href: `#${path}`, startOffset: '50%', textLength: '190', lengthAdjust: 'spacingAndGlyphs' }, text); t.append(tp); return t; };
  g.append(rim(`${id}t`, k.top), rim(`${id}b`, k.bottom));
  for (const [x, y] of [[22, 104], [178, 104]]) g.append(mk('text', { x, y, class: 'cs-star', stroke: 'none', 'text-anchor': 'middle' }, '★'));
  for (const [x, y, s] of [[78, 70, 11], [100, 64, 15], [122, 70, 11], [78, 140, 11], [100, 146, 15], [122, 140, 11]]) g.append(mk('text', { x, y, class: 'cs-star', stroke: 'none', 'text-anchor': 'middle', style: `font-size:${s}px` }, '★'));
  g.append(mk('line', { x1: 22, y1: 79, x2: 178, y2: 79, 'stroke-width': 2 }), mk('line', { x1: 22, y1: 121, x2: 178, y2: 121, 'stroke-width': 2 }));
  const long = k.word.length > 8;
  g.append(mk('text', { x: 100, y: long ? 110 : 114, class: 'cs-word', stroke: 'none', 'text-anchor': 'middle', textLength: long ? 168 : 160, lengthAdjust: 'spacingAndGlyphs', style: long ? 'font-size:27px' : '' }, k.word));
  svg.append(g);
  return svg;
}
