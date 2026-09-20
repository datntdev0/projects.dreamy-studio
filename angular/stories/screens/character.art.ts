type View = 'front' | 'back' | 'side' | 'upper';

interface Figure {
  skin: string;
  hair: string;
  hairKind: 'cover' | 'bun' | 'long' | 'short';
  width: number;
  height: number;
  colors: [string, string, string];
  long: boolean;
  hood: boolean;
  base: boolean;
  props: string;
}

interface Pose {
  figure: Figure;
  turn: number;
  back: boolean;
  cx: number;
  top: number;
  hem: number;
  yEnd: number;
}

export interface SheetArtInput {
  look: string;
  outfit: string;
  base: boolean;
  seed: number;
}

const BASE_COLOR = '#f2f2ee';
const NEUTRAL: [string, string, string] = ['#8a8f98', '#3a3f47', '#b9a98a'];
const INK = '#2a2226';
const SHOE = '#1a1719';
const COLORS: [string, string][] = [
  ['midnight blue', '#1f3b4d'],
  ['sea-teal', '#2f5d62'],
  ['teal', '#2f5d62'],
  ['navy', '#24344d'],
  ['blue', '#3d5a80'],
  ['wine red', '#7d2a3a'],
  ['red', '#8c3b2a'],
  ['gold', '#d9a441'],
  ['brass', '#d9a441'],
  ['leather brown', '#6b4f3a'],
  ['earth brown', '#7a5a40'],
  ['brown', '#6b4f3a'],
  ['parchment', '#c2b08a'],
  ['beige', '#b9a98a'],
  ['cream', '#d8c9a8'],
  ['white', BASE_COLOR],
  ['smoke grey', '#6b6f75'],
  ['dark grey', '#5f646c'],
  ['charcoal', '#33373e'],
  ['grey', '#8a8f98'],
  ['black', '#1d1b24'],
  ['green', '#4a6b4f'],
];
const VIEWS: View[] = ['front', 'back', 'side', 'upper'];
const LABELS = ['FRONT', 'BACK', 'SIDE', '3/4 UPPER'];

function has(pattern: RegExp, text: string): boolean {
  return pattern.test(text);
}

function colorsOf(text: string): [string, string, string] {
  const low = text.toLowerCase();
  const hits: [number, string][] = [];
  let rest = low;
  for (const [word, color] of COLORS) {
    const index = rest.search(new RegExp(`\\b${word}\\b`));
    if (index >= 0) {
      hits.push([index, color]);
      rest = rest.slice(0, index) + ' '.repeat(word.length) + rest.slice(index + word.length);
    }
  }
  hits.sort((a, b) => a[0] - b[0]);
  const picked = [...new Set([...hits.map((hit) => hit[1]), ...NEUTRAL])];
  return [picked[0], picked[1], picked[2]];
}

function skinOf(look: string): string {
  if (has(/pale/i, look)) {
    return '#e8d3c4';
  }
  return has(/weather|tan|brown skin/i, look) ? '#b98a68' : '#d6b399';
}

function hairOf(look: string): string {
  if (has(/(grey|gray|silver)[^,.]*hair/i, look)) {
    return '#b9bcc4';
  }
  if (has(/(black|dark)[^,.]*hair/i, look)) {
    return '#1f1c20';
  }
  return has(/red[^,.]*hair/i, look) ? '#8c3b2a' : '#3b2f2a';
}

function hairKindOf(look: string): Figure['hairKind'] {
  if (has(/hood|scarf/i, look)) {
    return 'cover';
  }
  if (has(/bun/i, look)) {
    return 'bun';
  }
  return has(/long[^,.]*hair/i, look) ? 'long' : 'short';
}

function figureOf(input: SheetArtInput): Figure {
  const look = input.look;
  return {
    skin: skinOf(look),
    hair: hairOf(look),
    hairKind: hairKindOf(look),
    width: has(/thin|slim|slender|lean|wiry/i, look) ? 0.82 : has(/broad|stocky/i, look) ? 1.18 : 1,
    height: has(/small|stooped|short/i, look) ? 0.92 : has(/tall/i, look) ? 1.04 : 1,
    colors: input.base ? [BASE_COLOR, BASE_COLOR, BASE_COLOR] : colorsOf(input.outfit),
    long: !input.base && has(/coat|cloak|robe|gown|dress/i, input.outfit),
    hood: has(/hood/i, input.outfit),
    base: input.base,
    props: input.base ? '' : input.outfit,
  };
}

function poseOf(figure: Figure, view: View, seed: number): Pose {
  const turn = view === 'side' ? 1 : view === 'upper' ? 0.5 : 0;
  const hip = 13 * figure.width * (1 - 0.4 * turn);
  return {
    figure,
    turn,
    back: view === 'back',
    cx: 60 + (seed % 3) - 1,
    top: 188 - 174 * figure.height,
    hem: figure.long ? 18 * figure.width * (1 - 0.35 * turn) : hip,
    yEnd: figure.long ? 158 : 122,
  };
}

function legOf(pose: Pose, x: number, shift: number): string {
  const { figure, yEnd } = pose;
  const w = figure.width;
  if (figure.base) {
    return `<rect x="${x}" y="${yEnd - 10}" width="${9 * w}" height="${198 - yEnd}" rx="2" fill="${figure.skin}"/><rect x="${x}" y="${yEnd - 10}" width="${9 * w}" height="26" rx="2" fill="${figure.colors[0]}"/><ellipse cx="${x + 4.5 * w + shift}" cy="186" rx="${6 * w}" ry="2.5" fill="${figure.skin}"/>`;
  }
  return `<rect x="${x}" y="${yEnd - 10}" width="${9 * w}" height="${198 - yEnd}" rx="2" fill="${figure.colors[1]}"/><rect x="${x - 1 + shift}" y="184" width="${11 * w}" height="5" rx="2" fill="${SHOE}"/>`;
}

function legsOf(pose: Pose): string {
  const w = pose.figure.width;
  const cx = pose.cx;
  return pose.turn > 0.9
    ? legOf(pose, cx - 5 * w, 2) + legOf(pose, cx - 3 * w, -1)
    : legOf(pose, cx - 11 * w, 0) + legOf(pose, cx + 2 * w, 0);
}

function armOf(pose: Pose, x: number, dx: number): string {
  const { figure, top } = pose;
  const w = figure.width;
  const hand = `<circle cx="${x + dx}" cy="${top + 94}" r="3.2" fill="${figure.skin}"/>`;
  if (figure.base) {
    return `<path d="M${x} ${top + 38} L${x + dx} ${top + 92}" stroke="${figure.skin}" stroke-width="${6 * w}" stroke-linecap="round"/><path d="M${x} ${top + 38} L${x + dx * 0.3} ${top + 54}" stroke="${figure.colors[0]}" stroke-width="${8 * w}" stroke-linecap="round"/>${hand}`;
  }
  return `<path d="M${x} ${top + 38} L${x + dx} ${top + 92}" stroke="${figure.colors[0]}" stroke-width="${7 * w}" stroke-linecap="round"/>${hand}`;
}

function bodyOf(pose: Pose): string {
  const { figure, cx, top, hem, yEnd, turn, back } = pose;
  const half = 15 * figure.width * (1 - 0.45 * turn);
  const hip = 13 * figure.width * (1 - 0.4 * turn);
  const arms =
    turn > 0.9
      ? armOf(pose, cx, 3)
      : armOf(pose, cx - half + 1, -4) + armOf(pose, cx + half - 1, 4);
  const torso = `<path d="M${cx - half} ${top + 36} Q${cx} ${top + 30} ${cx + half} ${top + 36} L${cx + hem} ${yEnd} L${cx - hem} ${yEnd} Z" fill="${figure.colors[0]}"/>`;
  const seam = back
    ? `<path d="M${cx} ${top + 34} L${cx} ${yEnd}" stroke="${figure.colors[1]}" stroke-width="1.2" opacity=".6"/>`
    : '';
  const belt = figure.base
    ? ''
    : `<rect x="${cx - hip}" y="${top + 66}" width="${hip * 2}" height="4" fill="${figure.colors[2]}" opacity=".85"/>`;
  return `${arms}${torso}${seam}${belt}`;
}

function faceOf(pose: Pose, hx: number, hy: number): string {
  if (pose.back) {
    return '';
  }
  if (pose.turn > 0.9) {
    return `<circle cx="${hx - 6}" cy="${hy + 1}" r="1.3" fill="${INK}"/>`;
  }
  const gap = pose.turn > 0.2 ? [-7, 2] : [-4.5, 4.5];
  return `<circle cx="${hx + gap[0]}" cy="${hy + 1}" r="1.3" fill="${INK}"/><circle cx="${hx + gap[1]}" cy="${hy + 1}" r="1.3" fill="${INK}"/><path d="M${hx - 3} ${hy + 8} L${hx + 3} ${hy + 8}" stroke="${INK}" stroke-width="1"/>`;
}

function headOf(pose: Pose): string {
  const { figure, cx, top, turn, back } = pose;
  const hx = cx - 4 * turn;
  const hy = top + 16;
  const rx = turn > 0.9 ? 10 : 11;
  const neck = `<rect x="${hx - 4}" y="${hy + 10}" width="8" height="12" fill="${figure.skin}"/>`;
  const tail =
    figure.hairKind === 'long'
      ? `<rect x="${hx - rx - 1}" y="${hy}" width="${(rx + 1) * 2}" height="${back ? 34 : 24}" rx="5" fill="${figure.hair}"/>`
      : '';
  const head = `<ellipse cx="${hx}" cy="${hy}" rx="${rx}" ry="13" fill="${figure.skin}"/>`;
  const cap = back
    ? `<ellipse cx="${hx}" cy="${hy - 1}" rx="${rx + 1}" ry="14" fill="${figure.hair}"/>`
    : `<path d="M${hx - rx - 1} ${hy + 2} A${rx + 1} 15 0 0 1 ${hx + rx + 1} ${hy + 2} Q${hx} ${hy - 9} ${hx - rx - 1} ${hy + 2}Z" fill="${figure.hair}"/>`;
  const bun =
    figure.hairKind === 'bun'
      ? `<circle cx="${hx}" cy="${hy - 15}" r="6" fill="${figure.hair}"/>`
      : '';
  const cover =
    figure.hairKind === 'cover' || figure.hood
      ? `<path d="M${hx - rx - 3} ${hy + 18} Q${hx - rx - 4} ${hy - 16} ${hx} ${hy - 16} Q${hx + rx + 4} ${hy - 16} ${hx + rx + 3} ${hy + 18} Q${hx} ${hy + 8} ${hx - rx - 3} ${hy + 18}Z" fill="${figure.hood ? figure.colors[0] : figure.colors[2]}"/>`
      : '';
  return `${neck}${tail}${head}${cap}${bun}${cover}${faceOf(pose, hx, hy)}`;
}

function propOf(pose: Pose): string {
  const { figure, cx, top, turn, back } = pose;
  const half = 15 * figure.width * (1 - 0.45 * turn);
  const color = figure.colors[2];
  if (back || !figure.props) {
    return '';
  }
  if (has(/ledger|book/i, figure.props)) {
    return `<rect x="${cx - 8 + turn * 6}" y="${top + 50}" width="16" height="13" rx="1.5" fill="${color}" stroke="${SHOE}" stroke-width=".8"/>`;
  }
  if (has(/lantern|lamp/i, figure.props)) {
    return `<rect x="${cx + half - 1 - turn * 8}" y="${top + 94}" width="9" height="13" rx="2" fill="${color}"/><rect x="${cx + half + 1 - turn * 8}" y="${top + 97}" width="5" height="7" rx="1" fill="#fff6d6"/>`;
  }
  return has(/brooch|sunburst/i, figure.props)
    ? `<circle cx="${cx - 6}" cy="${top + 46}" r="3" fill="${color}"/>`
    : '';
}

function figureSvg(figure: Figure, view: View, seed: number): string {
  const pose = poseOf(figure, view, seed);
  const shadow = `<ellipse cx="${pose.cx}" cy="190" rx="${26 * figure.width}" ry="3.5" fill="#000" opacity=".16"/>`;
  return `${shadow}${legsOf(pose)}${bodyOf(pose)}${propOf(pose)}${headOf(pose)}`;
}

function viewSvg(figure: Figure, view: View, index: number, seed: number): string {
  if (view === 'upper') {
    return `<svg x="480" y="2" width="160" height="190" viewBox="26 8 68 80">${figureSvg(figure, view, seed + index)}</svg>`;
  }
  return `<g transform="translate(${index * 160 + 22},2) scale(0.95)">${figureSvg(figure, view, seed + index)}</g>`;
}

export function sheetArt(input: SheetArtInput): string {
  const figure = figureOf(input);
  const views = VIEWS.map((view, index) => viewSvg(figure, view, index, input.seed)).join('');
  const lines = [160, 320, 480]
    .map((x) => `<path d="M${x} 10 V196" stroke="#8a8f98" stroke-dasharray="3 4" opacity=".5"/>`)
    .join('');
  const labels = LABELS.map(
    (label, index) =>
      `<text x="${index * 160 + 80}" y="207" text-anchor="middle" fill="#8a8f98" font-family="monospace" font-size="8" letter-spacing="1">${label}</text>`,
  ).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 212" width="1280" height="424"><rect width="640" height="212" fill="#2b2f36"/>${lines}${views}${labels}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
