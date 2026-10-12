const SVG_NS = 'http://www.w3.org/2000/svg';
const DATA_URL = 'data:image/svg+xml;charset=utf-8,';
const SKY_DAY = ['#f3c98b', '#8fb8d8'];
const SKY_NIGHT = ['#1c2340', '#3b3f6b'];
const GROUND_DAY = '#6d7f55';
const GROUND_NIGHT = '#1d2a2a';

function dataUrlOf(svg: string): string {
  return `${DATA_URL}${encodeURIComponent(svg)}`;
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
