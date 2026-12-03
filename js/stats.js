// "Collection at a glance": counts and small bar charts drawn from the games you own, with no chart library.
import { $, el, fill, ago, fmtRange } from './util.js';
import { icon } from './icons.js';
import { fxOn, WEIGHT_BANDS } from './util.js';
import { sfx } from './sfx.js';

const BANDS = [['Light', ...WEIGHT_BANDS.light, 1], ['Medium', ...WEIGHT_BANDS.medium, 2], ['Heavy', ...WEIGHT_BANDS.heavy, 3]];

/** Pure maths, so it can be tested without a page. games: index items. st: { statusOf, isCull, playsOf, lastPlayed }. */
export function computeStats(games, st) {
  const by = { owned: 0, sold: 0, given_away: 0, wish: 0 };
  let cull = 0, plays = 0;
  const why = new Map();
  const own = [];
  for (const g of games) {
    const s = st.statusOf(g.id);
    plays += st.playsOf(g.id);
    if (s === 'owned' && st.isCull(g.id)) {                    // on its way out: counted in the cull figures, not in what you own
      cull++; const r = st.cullReasonOf?.(g.id) || 'No reason given'; why.set(r, (why.get(r) || 0) + 1);
      continue;
    }
    by[s]++;
    if (s === 'owned') own.push(g);
  }
  const real = own.filter((g) => !g.wishOnly);
  const players = [1, 2, 3, 4, 5, 6].map((n) => [n === 6 ? '6+' : String(n), real.filter((g) => (n === 6 ? g.players[1] >= 6 : g.players[0] <= n && g.players[1] >= n)).length]);
  const withTime = real.filter((g) => g.minutes[1] > 0);
  const time = [['Up to 30 min', 0, 30], ['31 to 60 min', 31, 60], ['1 to 2 hours', 61, 120], ['Over 2 hours', 121, 1e9]]
    .map(([l, a, b]) => [l, withTime.filter((g) => g.minutes[1] >= a && g.minutes[1] <= b).length]);
  const withW = real.filter((g) => g.weight > 0);
  const weight = BANDS.map(([l, a, b, n]) => [l, withW.filter((g) => g.weight >= a && g.weight < b).length, n]);
  const withY = real.filter((g) => g.year);
  const eras = [['Before 2000', 0, 1999], ['2000s', 2000, 2009], ['2010s', 2010, 2019], ['2020s', 2020, 9999]]
    .map(([l, a, b]) => [l, withY.filter((g) => g.year >= a && g.year <= b).length]);
  const rating = [5, 4, 3, 2, 1].map((n) => [`${n} star${n > 1 ? 's' : ''}`, real.filter((g) => st.ratingOf?.(g.id) === n).length]);
  const unrated = real.filter((g) => !st.ratingOf?.(g.id)).length;
  if (real.length > unrated) rating.push(['Not rated', unrated]);        // the chart only appears once you have rated something
  const pick = (arr, fn, dir) => arr.length ? [...arr].sort((a, b) => dir * (fn(a) - fn(b)))[0] : null;
  const played = real.filter((g) => st.playsOf(g.id) > 0);
  const unplayed = real.filter((g) => !st.playsOf(g.id));
  return {
    by, cull, plays, owned: real.length, rating: real.length > unrated ? rating : [], why: [...why].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), players, time, weight, eras,
    unplayed: unplayed.length,
    heaviest: pick(withW, (g) => g.weight, -1), lightest: pick(withW, (g) => g.weight, 1),
    oldest: pick(withY, (g) => g.year, 1), newest: pick(withY, (g) => g.year, -1),
    mostPlayed: pick(played, (g) => st.playsOf(g.id), -1),
    longestUnplayed: pick(played, (g) => Date.parse(st.lastPlayed(g.id)) || 0, 1),
  };
}

export function renderStats(body, games, st, animate = true) {
  const s = computeStats(games, st);
  const tile = (name, n, label) => el('div', { class: 'stile' }, icon(name, 'ic'), el('b', { text: String(n) }), el('span', { text: label }));
  const bars = (title, rows, ic) => {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return el('section', { class: 'sec schart' }, el('h3', {}, icon(ic, 'ic'), title),
      ...rows.map(([l, n]) => el('div', { class: 'sbar', title: `${l}: ${n}` },
        el('span', { class: 'sl', text: l }),
        el('span', { class: 'st' }, el('i', { style: `width:${Math.max(n ? 3 : 0, (n / max) * 100)}%` })),
        el('span', { class: 'sn', text: String(n) }))));
  };
  const note = (label, g, val) => g ? el('div', { class: 'snote' }, el('span', { text: label }), el('b', { text: g.title }), el('small', { text: val })) : null;
  const wLabel = (g) => (g.weight ? `weight ${g.weight.toFixed(1)}` : '');
  fill(body,
    el('div', { class: 'stiles' },
      tile('owned', s.by.owned, 'Owned'), tile('sold', s.by.sold, 'Sold'), tile('given_away', s.by.given_away, 'Given away'),
      tile('wish', s.by.wish, 'Wish'), tile('cull', s.cull, 'To cull'), tile('played', s.plays, s.plays === 1 ? 'Play logged' : 'Plays logged')),
    s.owned ? el('p', { class: 'sline', text: `${s.owned} games on your shelf${s.unplayed ? `, ${s.unplayed} never played` : ''}. The charts below count the games you own${s.cull ? ', not the ones on your cull list' : ''}.` }) : el('p', { class: 'sline', text: 'Nothing on your shelf yet.' }),
    el('div', { class: 'scharts' },
      bars('Players it can seat', s.players, 'players'),
      bars('Time it takes', s.time, 'clock'),
      bars('Weight', s.weight.map(([l, n]) => [l, n]), 'heavy'),
      bars('Released', s.eras, 'calendar'),
      s.rating.length ? bars('How you rate your games', s.rating, 'star') : null,
      s.why.length ? bars('Why they got culled', s.why, 'cull') : null),
    el('section', { class: 'sec' }, el('h3', { text: 'Notable' }),
      el('div', { class: 'snotes' },
        note('Heaviest', s.heaviest, s.heaviest ? wLabel(s.heaviest) : ''),
        note('Lightest', s.lightest, s.lightest ? wLabel(s.lightest) : ''),
        note('Oldest', s.oldest, s.oldest ? String(s.oldest.year) : ''),
        note('Newest', s.newest, s.newest ? String(s.newest.year) : ''),
        note('Most played', s.mostPlayed, s.mostPlayed ? `${st.playsOf(s.mostPlayed.id)} plays` : ''),
        note('Longest since played', s.longestUnplayed, s.longestUnplayed ? ago(st.lastPlayed(s.longestUnplayed.id)) : ''))));
  if (animate && fxOn()) animateStats(body);
}

/** The numbers count up from zero and the bars grow, tile after tile. */
function animateStats(body) {
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const count = (node, delay, dur) => {
    const to = Number(node.textContent);
    if (!Number.isFinite(to) || to <= 0) return;
    node.textContent = '0';
    const t0 = performance.now() + delay;
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - t0) / dur));
      node.textContent = String(Math.round(to * ease(k)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  body.querySelectorAll('.stile').forEach((t, i) => {
    t.animate([{ transform: 'translateY(14px) scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: i * 90, easing: 'cubic-bezier(.2,.9,.3,1.2)', fill: 'backwards' });
    count(t.querySelector('b'), i * 90, 800);
    setTimeout(() => sfx('tick'), i * 90 + 60);
  });
  body.querySelectorAll('.schart').forEach((c, ci) => c.querySelectorAll('.sbar').forEach((b, i) => {
    b.querySelector('.st i').animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 700, delay: 500 + ci * 120 + i * 60, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    count(b.querySelector('.sn'), 500 + ci * 120 + i * 60, 600);
  }));
}
