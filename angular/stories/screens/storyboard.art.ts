import { SheetLayout } from '@features/storyboard/storyboard.models';
import { panelPrompt, usedPanels } from '@features/storyboard/storyboard.rules';

export type PanelShot = 'wide' | 'medium' | 'close' | 'extreme' | 'shoulder' | 'pov';

export interface StoryboardArtInput {
  prompt: string;
  layout: SheetLayout;
  seed: number;
}

export interface SheetSize {
  width: number;
  height: number;
}

interface PanelScene {
  shot: PanelShot;
  seed: number;
  night: boolean;
}

export const PANEL_WIDTH = 320;
export const PANEL_HEIGHT = 180;
export const SHEET_MARGIN = 12;
export const SHEET_GUTTER = 12;
const DATA_URL = 'data:image/svg+xml;charset=utf-8,';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PAGE = '#ffffff';
const PAPER = '#ede8dc';
const INK_DARK = '#1e2226';
const INK_MID = '#474e55';
const INK_LIGHT = '#8b9298';
const FOG = '#f7f5ef';
const LAMP = '#e5b04e';
const SHOT_CYCLE: PanelShot[] = ['wide', 'medium', 'shoulder', 'close', 'pov', 'extreme'];
const SHOT_WORDS: [RegExp, PanelShot][] = [
  [/extreme close-up/i, 'extreme'],
  [/over-the-shoulder/i, 'shoulder'],
  [/\bpov\b/i, 'pov'],
  [/close-up/i, 'close'],
  [/medium/i, 'medium'],
  [/wide/i, 'wide'],
];

export function sheetSize(layout: SheetLayout): SheetSize {
  return {
    width: layout.cols * PANEL_WIDTH + (layout.cols - 1) * SHEET_GUTTER + 2 * SHEET_MARGIN,
    height: layout.rows * PANEL_HEIGHT + (layout.rows - 1) * SHEET_GUTTER + 2 * SHEET_MARGIN,
  };
}

export function shotOf(line: string, index: number): PanelShot {
  const head = line.split(',')[0];
  const hit = SHOT_WORDS.find(([pattern]) => pattern.test(head));
  return hit ? hit[1] : SHOT_CYCLE[index % SHOT_CYCLE.length];
}

function pick(seed: number, values: number[]): number {
  return values[Math.abs(seed) % values.length];
}

function sceneOf(input: StoryboardArtInput, index: number): PanelScene {
  return {
    shot: shotOf(panelPrompt(input.prompt, index), index),
    seed: input.seed * 7 + index,
    night: /night|dusk/i.test(input.prompt.split('\n')[0] ?? ''),
  };
}

function skyOf(scene: PanelScene, horizon: number): string {
  const depth = scene.night ? 0.42 : 0.16;
  const streak = pick(scene.seed, [24, 40, 58]);
  return `<rect width="${PANEL_WIDTH}" height="${PANEL_HEIGHT}" fill="${PAPER}"/><rect width="${PANEL_WIDTH}" height="${horizon}" fill="${INK_LIGHT}" opacity="${depth}"/><path d="M0 ${streak} Q80 ${streak - 8} 160 ${streak + 2} T320 ${streak - 4} V${streak + 10} Q240 ${streak + 16} 160 ${streak + 10} T0 ${streak + 12}Z" fill="${INK_MID}" opacity=".18"/>`;
}

function hillsOf(scene: PanelScene, horizon: number): string {
  const peak = pick(scene.seed, [60, 120, 210, 260]);
  return `<path d="M0 ${horizon} Q${peak - 50} ${horizon - 22} ${peak} ${horizon - 30} T${PANEL_WIDTH} ${horizon - 10} V${horizon}Z" fill="${INK_MID}" opacity=".32"/>`;
}

function seaOf(horizon: number): string {
  const waves = [14, 30, 50]
    .map(
      (offset, row) =>
        `<path d="M${row * 18} ${horizon + offset} q20 -4 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="${INK_DARK}" stroke-width="1.2" fill="none" opacity=".3"/>`,
    )
    .join('');
  return `<rect y="${horizon}" width="${PANEL_WIDTH}" height="${PANEL_HEIGHT - horizon}" fill="${INK_MID}" opacity=".38"/>${waves}`;
}

function fogOf(scene: PanelScene): string {
  const y = pick(scene.seed, [96, 112, 128]);
  return `<ellipse cx="90" cy="${y}" rx="120" ry="12" fill="${FOG}" opacity=".55"/><ellipse cx="250" cy="${y + 14}" rx="110" ry="9" fill="${FOG}" opacity=".45"/>`;
}

function glowOf(x: number, y: number, radius: number): string {
  return [1, 0.66, 0.36]
    .map(
      (scale, step) =>
        `<circle cx="${x}" cy="${y}" r="${radius * scale}" fill="${LAMP}" opacity="${0.18 + step * 0.22}"/>`,
    )
    .join('');
}

function lighthouseOf(x: number, base: number, scale: number): string {
  const height = 96 * scale;
  const top = base - height;
  const half = 9 * scale;
  return `<path d="M${x - half * 1.4} ${base} L${x - half} ${top + 14 * scale} L${x + half} ${top + 14 * scale} L${x + half * 1.4} ${base}Z" fill="${INK_DARK}" opacity=".85"/><rect x="${x - half * 1.1}" y="${top}" width="${half * 2.2}" height="${14 * scale}" fill="${INK_DARK}"/>${glowOf(x, top + 7 * scale, 16 * scale)}`;
}

function figureOf(x: number, base: number, scale: number, tone: string): string {
  const top = base - 100 * scale;
  const shoulder = 13 * scale;
  const hem = 17 * scale;
  return `<circle cx="${x}" cy="${top + 10 * scale}" r="${9 * scale}" fill="${tone}"/><path d="M${x - shoulder} ${top + 24 * scale} Q${x} ${top + 18 * scale} ${x + shoulder} ${top + 24 * scale} L${x + hem} ${base} L${x - hem} ${base}Z" fill="${tone}"/>`;
}

function bustOf(x: number, y: number, radius: number, tone: string): string {
  const width = radius * 2.7;
  return `<path d="M${x - width} ${PANEL_HEIGHT} Q${x - width * 0.9} ${y + radius * 1.3} ${x} ${y + radius * 1.2} Q${x + width * 0.9} ${y + radius * 1.3} ${x + width} ${PANEL_HEIGHT}Z" fill="${tone}"/><ellipse cx="${x}" cy="${y}" rx="${radius}" ry="${radius * 1.18}" fill="${tone}"/>`;
}

function lanternOf(x: number, y: number, scale: number): string {
  const width = 14 * scale;
  const height = 22 * scale;
  return `${glowOf(x, y, 26 * scale)}<path d="M${x - width / 2} ${y - height / 2} h${width} v${height} h${-width}Z" fill="none" stroke="${INK_DARK}" stroke-width="${2 * scale}"/><path d="M${x - width / 3} ${y - height / 2} Q${x} ${y - height} ${x + width / 3} ${y - height / 2}" fill="none" stroke="${INK_DARK}" stroke-width="${1.6 * scale}"/><ellipse cx="${x}" cy="${y + 2 * scale}" rx="${3 * scale}" ry="${5 * scale}" fill="${FOG}"/>`;
}

function eyeOf(scene: PanelScene): string {
  const x = pick(scene.seed, [140, 160, 180]);
  return `<rect width="${PANEL_WIDTH}" height="${PANEL_HEIGHT}" fill="${INK_MID}" opacity=".55"/><path d="M${x - 110} 92 Q${x} 30 ${x + 110} 92 Q${x} 150 ${x - 110} 92Z" fill="${FOG}"/><circle cx="${x}" cy="90" r="34" fill="${INK_MID}"/><circle cx="${x}" cy="90" r="15" fill="${INK_DARK}"/><circle cx="${x + 10}" cy="80" r="6" fill="${LAMP}" opacity=".85"/><path d="M${x - 116} 86 Q${x} 18 ${x + 116} 86" stroke="${INK_DARK}" stroke-width="6" fill="none"/>`;
}

function widePanel(scene: PanelScene): string {
  const horizon = pick(scene.seed, [104, 112, 118]);
  const tower = pick(scene.seed, [64, 236, 150, 270]);
  const walker = tower > 160 ? 70 : 230;
  return `${skyOf(scene, horizon)}${hillsOf(scene, horizon)}${seaOf(horizon)}${lighthouseOf(tower, horizon + 6, 0.9)}<path d="M0 150 L${walker + 40} 146 L${walker + 60} 180 H0Z" fill="${INK_DARK}" opacity=".7"/>${figureOf(walker, 148, 0.26, INK_DARK)}${fogOf(scene)}`;
}

function mediumPanel(scene: PanelScene): string {
  const horizon = 118;
  const x = pick(scene.seed, [104, 150, 196]);
  const partner = scene.seed % 2 === 0 ? figureOf(x + 92, 214, 0.95, INK_MID) : '';
  return `${skyOf(scene, horizon)}${seaOf(horizon)}${lighthouseOf(x > 150 ? 44 : 276, horizon + 2, 0.42)}${fogOf(scene)}${partner}${figureOf(x, 226, 1.15, INK_DARK)}${lanternOf(x + 34, 140, 0.7)}`;
}

function closePanel(scene: PanelScene): string {
  const x = pick(scene.seed, [130, 160, 190]);
  const side = x < 160 ? x + 92 : x - 92;
  return `${skyOf(scene, PANEL_HEIGHT)}${glowOf(side, 64, 58)}${bustOf(x, 78, 38, INK_DARK)}<ellipse cx="${x + (side > x ? 14 : -14)}" cy="74" rx="20" ry="36" fill="${LAMP}" opacity=".22"/>`;
}

function extremePanel(scene: PanelScene): string {
  return scene.seed % 2 === 0
    ? eyeOf(scene)
    : `${skyOf(scene, PANEL_HEIGHT)}<rect width="${PANEL_WIDTH}" height="${PANEL_HEIGHT}" fill="${INK_DARK}" opacity=".35"/>${lanternOf(pick(scene.seed, [140, 170, 190]), 98, 2.6)}<ellipse cx="96" cy="44" rx="30" ry="16" fill="${INK_DARK}" opacity=".8"/>`;
}

function shoulderPanel(scene: PanelScene): string {
  const horizon = pick(scene.seed, [108, 116]);
  const subject = pick(scene.seed, [200, 224, 248]);
  return `${skyOf(scene, horizon)}${hillsOf(scene, horizon)}${seaOf(horizon)}${fogOf(scene)}${figureOf(subject, 172, 0.72, INK_MID)}${lanternOf(subject + 22, 128, 0.45)}${bustOf(68, 112, 46, INK_DARK)}`;
}

function povPanel(scene: PanelScene): string {
  const horizon = 96;
  const tower = pick(scene.seed, [110, 200, 160]);
  const beam = `<path d="M${tower} ${horizon - 40} L${PANEL_WIDTH} ${horizon - 70} L${PANEL_WIDTH} ${horizon - 20}Z" fill="${LAMP}" opacity=".3"/>`;
  const frame = `<path fill-rule="evenodd" d="M0 0 H${PANEL_WIDTH} V${PANEL_HEIGHT} H0Z M34 20 H286 V160 H34Z" fill="${INK_DARK}" opacity=".9"/><path d="M160 20 V160 M34 90 H286" stroke="${INK_DARK}" stroke-width="5"/>`;
  return `${skyOf(scene, horizon)}${seaOf(horizon)}${beam}${lighthouseOf(tower, horizon + 4, 0.6)}${fogOf(scene)}${frame}`;
}

const PANELS: Record<PanelShot, (scene: PanelScene) => string> = {
  wide: widePanel,
  medium: mediumPanel,
  close: closePanel,
  extreme: extremePanel,
  shoulder: shoulderPanel,
  pov: povPanel,
};

function tagOf(index: number): string {
  return `<rect x="6" y="6" width="22" height="15" rx="2" fill="${PAGE}" opacity=".88"/><text x="17" y="17" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="${INK_DARK}">${index + 1}</text>`;
}

function panelBody(input: StoryboardArtInput, index: number): string {
  const scene = sceneOf(input, index);
  return `${PANELS[scene.shot](scene)}${tagOf(index)}`;
}

function cellOf(input: StoryboardArtInput, index: number): string {
  const row = Math.floor(index / input.layout.cols);
  const col = index % input.layout.cols;
  const x = SHEET_MARGIN + col * (PANEL_WIDTH + SHEET_GUTTER);
  const y = SHEET_MARGIN + row * (PANEL_HEIGHT + SHEET_GUTTER);
  return `<svg x="${x}" y="${y}" width="${PANEL_WIDTH}" height="${PANEL_HEIGHT}" viewBox="0 0 ${PANEL_WIDTH} ${PANEL_HEIGHT}">${panelBody(input, index)}</svg>`;
}

function dataUrlOf(svg: string): string {
  return `${DATA_URL}${encodeURIComponent(svg)}`;
}

export function storyboardSheetArt(input: StoryboardArtInput): string {
  const { width, height } = sheetSize(input.layout);
  const count = Math.min(usedPanels(input.prompt), input.layout.rows * input.layout.cols);
  const cells = Array.from({ length: count }, (_, index) => cellOf(input, index)).join('');
  return dataUrlOf(
    `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${PAGE}"/>${cells}</svg>`,
  );
}

export function panelArt(input: StoryboardArtInput, index: number): string {
  return dataUrlOf(
    `<svg xmlns="${SVG_NS}" width="${PANEL_WIDTH}" height="${PANEL_HEIGHT}" viewBox="0 0 ${PANEL_WIDTH} ${PANEL_HEIGHT}">${panelBody(input, index)}</svg>`,
  );
}
