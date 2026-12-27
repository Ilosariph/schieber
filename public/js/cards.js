// Swiss-German card faces as inline SVG/HTML. Own drawings of the four suit symbols
// (Eicheln, Schellen, Rosen, Schilten); no images, scales with the --cw card width.
import { RANKS, rank, suit, SUITS } from './schieber.js';

const ICONS = [
  // Eicheln: acorn with a hatched cap and a stem
  `<path d="M12 2.2c.5 0 .9.4.9.9v1.6h-1.8V3.1c0-.5.4-.9.9-.9z" fill="#5a3b1c"/>
   <path d="M5.2 10.2c0-3.4 3-5.8 6.8-5.8s6.8 2.4 6.8 5.8c0 .6-.5 1-1 1H6.2c-.6 0-1-.4-1-1z" fill="#6b4420"/>
   <path d="M7 6.6l9.4 4.4M9.3 5.2l8.5 4.3M6 8.8l6 2.4M12.2 4.6l-5.8 5.8M15.6 5.4l-6 5.8M18.2 7.6l-3.6 3.6" stroke="#9a6a35" stroke-width=".7" fill="none"/>
   <path d="M6.4 11.2h11.2c0 5.2-2.6 9.6-5.6 10.6-3-1-5.6-5.4-5.6-10.6z" fill="#d49a45"/>
   <path d="M9 12.5c.2 3 1.2 5.6 2.6 7" stroke="#f1c983" stroke-width="1" fill="none" stroke-linecap="round"/>`,
  // Schellen: round bell, red band, slot and loop
  `<circle cx="12" cy="3.2" r="1.6" fill="none" stroke="#8a6416" stroke-width="1.1"/>
   <circle cx="12" cy="13" r="8.6" fill="#e9b22c"/>
   <path d="M3.6 11.4h16.8v3.2H3.6z" fill="#c8372d"/>
   <circle cx="12" cy="13" r="8.6" fill="none" stroke="#8a6416" stroke-width=".8"/>
   <path d="M12 16.6v4.2" stroke="#5a3b10" stroke-width="1.4" stroke-linecap="round"/>
   <circle cx="12" cy="18" r="1.3" fill="#5a3b10"/>
   <path d="M7.4 8.6a6 6 0 0 1 3.2-2.4" stroke="#fbe7a6" stroke-width="1.2" fill="none" stroke-linecap="round"/>`,
  // Rosen: five red petals, golden centre, green tips
  `<g fill="#3f8a4f"><path d="M12 1.2l1.6 3.4h-3.2z"/><path d="M22.4 8.8l-3 2.2-1-3z"/><path d="M18.6 21.2l-2.7-2.5 2.8-1.6z"/><path d="M5.4 21.2l.1-4.1 2.8 1.6z"/><path d="M1.6 8.8l4-.8-1 3z"/></g>
   <g fill="#c8372d"><circle cx="12" cy="6.6" r="4.2"/><circle cx="17.4" cy="10.6" r="4.2"/><circle cx="15.4" cy="17" r="4.2"/><circle cx="8.6" cy="17" r="4.2"/><circle cx="6.6" cy="10.6" r="4.2"/></g>
   <circle cx="12" cy="12.4" r="4.6" fill="#a32b23"/>
   <circle cx="12" cy="12.4" r="2.6" fill="#f2c94c"/>
   <g fill="#a87a14"><circle cx="11" cy="11.6" r=".5"/><circle cx="13" cy="11.8" r=".5"/><circle cx="12" cy="13.4" r=".5"/></g>`,
  // Schilten: heraldic shield, red with a golden band and black rim
  `<path d="M3.4 3.2h17.2v7.4c0 5.6-3.8 9.4-8.6 11.2-4.8-1.8-8.6-5.6-8.6-11.2z" fill="#c8372d" stroke="#2c2826" stroke-width="1.2" stroke-linejoin="round"/>
   <path d="M4 8.4h16v4.2H4z" fill="#e9b22c"/>
   <path d="M12 3.2v18.6" stroke="#2c2826" stroke-width=".9"/>
   <path d="M3.4 3.2h17.2v7.4c0 5.6-3.8 9.4-8.6 11.2-4.8-1.8-8.6-5.6-8.6-11.2z" fill="none" stroke="#2c2826" stroke-width="1.2" stroke-linejoin="round"/>`,
];

export const suitIcon = (s, cls = 'si') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[s]}</svg>`;

/** Mode icon: suit symbol, or arrows for Obenabe / Undenufe. */
export function modeIcon(mode, cls = 'si') {
  if (mode < 4) return suitIcon(mode, cls);
  const up = mode === 4;
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${up ? 'M12 3l7 8h-4.5v10h-5V11H5z' : 'M12 21l7-8h-4.5V3h-5v10H5z'}" fill="currentColor"/></svg>`;
}

// Pip layouts for 6–9 as [col 0..2, row 0..4] on a 3×5 grid.
const PIPS = {
  0: [[0, 0], [2, 0], [0, 2], [2, 2], [0, 4], [2, 4]],
  1: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2], [0, 4], [2, 4]],
  2: [[0, 0], [2, 0], [0, 1.33], [2, 1.33], [0, 2.67], [2, 2.67], [0, 4], [2, 4]],
  3: [[0, 0], [2, 0], [0, 1.33], [2, 1.33], [1, 2], [0, 2.67], [2, 2.67], [0, 4], [2, 4]],
};

const BANNER = s => `<svg class="banner" viewBox="0 0 40 56" aria-hidden="true">
  <path d="M8 4v50" stroke="#6b4420" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M9 6h24l-5 9 5 9H9z" fill="${s === 2 || s === 3 ? '#c8372d' : s === 1 ? '#e9b22c' : '#3f8a4f'}" stroke="#2c2826" stroke-width="1"/>
  <g transform="translate(13 9) scale(.5)">${ICONS[s]}</g></svg>`;

function face(c) {
  const s = suit(c);
  const r = rank(c);
  if (r <= 3) {
    return `<span class="pips">${PIPS[r].map(([x, y]) => `<i style="left:${x * 50}%;top:${y * 25}%">${suitIcon(s)}</i>`).join('')}</span>`;
  }
  if (r === 4) return `<span class="art">${BANNER(s)}</span>`;
  if (r === 8) return `<span class="art ace">${suitIcon(s, 'si big')}</span>`;
  return `<span class="art court"><b>${RANKS[r]}</b>${suitIcon(s, 'si mid')}</span>`;
}

export const cardLabel = c => `${SUITS[suit(c)]} ${['6', '7', '8', '9', 'Banner', 'Under', 'Ober', 'König', 'Ass'][rank(c)]}`;

/** Card face. tag: 'button' for the playable hand, 'div' elsewhere. */
export function cardHTML(c, { tag = 'div', cls = '', attrs = '' } = {}) {
  const ix = `<span class="ix"><b>${RANKS[rank(c)]}</b>${suitIcon(suit(c))}</span>`;
  return `<${tag} class="card s${suit(c)} ${cls}" data-c="${c}" aria-label="${cardLabel(c)}" ${attrs}>${ix}${face(c)}<span class="ix flip">${`<b>${RANKS[rank(c)]}</b>`}${suitIcon(suit(c))}</span></${tag}>`;
}

export const backHTML = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;
