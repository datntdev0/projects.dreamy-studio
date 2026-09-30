const TEXT_SELECTOR = '.sc-t[data-id]';
const PAGE_WRAP_SELECTOR = '.sc-pagewrap';
const PAGE_SELECTOR = '.sc-page';

export function guardPageMargin(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  const onMargin = target === event.currentTarget || !!target?.closest(PAGE_WRAP_SELECTOR);
  if (!target || !onMargin || target.closest(PAGE_SELECTOR)) {
    return;
  }
  event.preventDefault();
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.closest(PAGE_SELECTOR)) {
    active.blur();
  }
}

export function placeCaret(element: HTMLElement): void {
  element.focus();
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function textFieldsIn(scope: Element | null): HTMLElement[] {
  return Array.from(scope?.querySelectorAll<HTMLElement>(TEXT_SELECTOR) ?? []);
}

function atStart(selection: Selection | null): boolean {
  return !!selection && selection.isCollapsed && selection.anchorOffset === 0;
}

function atEnd(selection: Selection | null, element: HTMLElement): boolean {
  return (
    !!selection && selection.isCollapsed && selection.anchorOffset >= element.textContent.length
  );
}

export function arrowTarget(
  key: string,
  element: HTMLElement,
  fields: HTMLElement[],
): HTMLElement | null {
  const selection = getSelection();
  const index = fields.indexOf(element);
  if (key === 'ArrowUp' && atStart(selection)) {
    return fields[index - 1] ?? null;
  }
  if (key === 'ArrowDown' && atEnd(selection, element)) {
    return fields[index + 1] ?? null;
  }
  return null;
}
