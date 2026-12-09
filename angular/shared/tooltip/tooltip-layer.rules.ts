import { TipPoint, TipRequest, TipSide } from './tooltip-layer.models';

const TIP_ATTRIBUTES: [string, TipSide][] = [
  ['data-tip', 'bottom'],
  ['data-tip-r', 'right'],
  ['data-tip-t', 'top'],
];
const TIP_SELECTOR = '[data-tip], [data-tip-r], [data-tip-t]';
const GAP = 6;
const MARGIN = 4;

export function tipAnchor(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(TIP_SELECTOR) : null;
}

export function tipRequest(anchor: HTMLElement): TipRequest | null {
  for (const [attribute, side] of TIP_ATTRIBUTES) {
    const text = anchor.getAttribute(attribute)?.trim();
    if (text) {
      return { text, side, anchor: anchor.getBoundingClientRect() };
    }
  }
  return null;
}

export function tipPoint(request: TipRequest, width: number, height: number): TipPoint {
  const rect = request.anchor;
  const point =
    request.side === 'right' ? besideOf(rect, width, height) : aboveOrBelow(request, width, height);
  return {
    left: clamp(point.left, MARGIN, window.innerWidth - width - MARGIN),
    top: clamp(point.top, MARGIN, window.innerHeight - height - MARGIN),
  };
}

function aboveOrBelow(request: TipRequest, width: number, height: number): TipPoint {
  const rect = request.anchor;
  const below = rect.bottom + GAP;
  const above = rect.top - GAP - height;
  const fitsBelow = below + height <= window.innerHeight - MARGIN;
  const fitsAbove = above >= MARGIN;
  const preferAbove = request.side === 'top';
  const top =
    (preferAbove && fitsAbove) || (!preferAbove && !fitsBelow && fitsAbove) ? above : below;
  return { left: rect.left + rect.width / 2 - width / 2, top };
}

function besideOf(rect: DOMRect, width: number, height: number): TipPoint {
  const right = rect.right + GAP;
  const fitsRight = right + width <= window.innerWidth - MARGIN;
  return {
    left: fitsRight ? right : rect.left - GAP - width,
    top: rect.top + rect.height / 2 - height / 2,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(Math.max(min, max), value));
}
