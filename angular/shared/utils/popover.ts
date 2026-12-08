export type PopoverAlign = 'start' | 'end';

const POPOVER_GAP = 4;

function placeHorizontally(anchor: DOMRect, style: CSSStyleDeclaration, align: PopoverAlign): void {
  if (align === 'end') {
    const right = Math.max(POPOVER_GAP, window.innerWidth - anchor.right);
    style.left = 'auto';
    style.right = `${right}px`;
    style.maxWidth = `${window.innerWidth - right - POPOVER_GAP}px`;
    return;
  }
  const left = Math.max(POPOVER_GAP, anchor.left);
  style.left = `${left}px`;
  style.right = 'auto';
  style.maxWidth = `${window.innerWidth - left - POPOVER_GAP}px`;
}

export function placePopover(
  anchorElement: HTMLElement,
  menu: HTMLElement,
  align: PopoverAlign,
): void {
  const anchor = anchorElement.getBoundingClientRect();
  const style = menu.style;
  const below = window.innerHeight - anchor.bottom - POPOVER_GAP * 2;
  const above = anchor.top - POPOVER_GAP * 2;
  style.minWidth = `${anchor.width}px`;
  placeHorizontally(anchor, style, align);
  if (below >= above) {
    style.top = `${anchor.bottom + POPOVER_GAP}px`;
    style.bottom = 'auto';
    style.maxHeight = `${below}px`;
    return;
  }
  style.top = 'auto';
  style.bottom = `${window.innerHeight - anchor.top + POPOVER_GAP}px`;
  style.maxHeight = `${above}px`;
}
