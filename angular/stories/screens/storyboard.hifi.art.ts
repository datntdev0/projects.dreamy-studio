const SVG_NS = 'http://www.w3.org/2000/svg';
const DATA_URL = 'data:image/svg+xml;charset=utf-8,';
const SKY_DAY = ['#f3c98b', '#8fb8d8'];
const SKY_NIGHT = ['#1c2340', '#3b3f6b'];
const GROUND_DAY = '#6d7f55';
const GROUND_NIGHT = '#1d2a2a';

function dataUrlOf(svg: string): string {
  return `${DATA_URL}${encodeURIComponent(svg)}`;
}

function initialsOf(name: string): string {
  return name.split(' ').slice(0, 2).map(firstLetter).join('').toUpperCase();
}

function firstLetter(word: string): string {
  return word.charAt(0);
}

export function lookArt(name: string, variant: string, color: string, wide: boolean): string {
  const width = wide ? 320 : 240;
  const height = wide ? 180 : 320;
  const cx = width / 2;
  const figure = wide
    ? `<path d="M0 ${height * 0.7} L${width * 0.3} ${height * 0.35} L${width * 0.55} ${height * 0.6} L${width * 0.75} ${height * 0.4} L${width} ${height * 0.7} V${height} H0Z" fill="${color}" opacity="0.85"/>`
    : `<circle cx="${cx}" cy="${height * 0.3}" r="${width * 0.17}" fill="${color}"/><path d="M${cx - width * 0.3} ${height} Q${cx} ${height * 0.38} ${cx + width * 0.3} ${height}Z" fill="${color}" opacity="0.85"/>`;
  return dataUrlOf(
    `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#24222c"/>${figure}<rect y="${height - 34}" width="${width}" height="34" fill="rgba(0,0,0,0.55)"/><text x="10" y="${height - 13}" font-family="sans-serif" font-size="14" fill="#fff">${initialsOf(name)} · ${variant}</text></svg>`,
  );
}

function figureOf(color: string, index: number, count: number): string {
  const x = 320 * ((index + 1) / (count + 1));
  const scale = index === 0 ? 1 : 0.8;
  const head = 14 * scale;
  return `<circle cx="${x}" cy="${100 - 18 * scale}" r="${head}" fill="${color}"/><path d="M${x - 22 * scale} 160 Q${x} ${70 + 20 * (1 - scale)} ${x + 22 * scale} 160Z" fill="${color}"/>`;
}

export function hifiArt(colors: string[], night: boolean, seed: number): string {
  const [top, bottom] = night ? SKY_NIGHT : SKY_DAY;
  const ground = night ? GROUND_NIGHT : GROUND_DAY;
  const ridge = 90 + (seed % 5) * 6;
  const figures = colors.map((color, index) => figureOf(color, index, colors.length)).join('');
  const moon = night ? '<circle cx="262" cy="36" r="16" fill="#f4efd2" opacity="0.9"/>' : '';
  return dataUrlOf(
    `<svg xmlns="${SVG_NS}" width="320" height="180" viewBox="0 0 320 180"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="320" height="180" fill="url(#s)"/>${moon}<path d="M0 ${ridge} L80 ${ridge - 30} L150 ${ridge - 6} L230 ${ridge - 40} L320 ${ridge - 10} V180 H0Z" fill="${ground}" opacity="0.7"/><rect y="150" width="320" height="30" fill="${ground}"/>${figures}</svg>`,
  );
}
