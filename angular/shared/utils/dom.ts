type TextField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function fieldValue(event: Event): string {
  return (event.target as TextField).value;
}

export function setFieldValue(event: Event, value: string): void {
  (event.target as TextField).value = value;
}

export function fieldChecked(event: Event): boolean {
  return (event.target as HTMLInputElement).checked;
}

const FIELD_SELECTOR = 'input,textarea,select';
const MODAL_SELECTOR = '.modal';

export function isFieldTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(FIELD_SELECTOR) !== null;
}

export function isDeleteShortcut(event: KeyboardEvent): boolean {
  return event.key === 'Delete' && !isFieldTarget(event.target);
}

export function isModalOpen(): boolean {
  return document.querySelector(MODAL_SELECTOR) !== null;
}

const MENU_ITEM_SELECTOR = 'button:not([disabled])';

export function moveMenuFocus(menu: HTMLElement, event: KeyboardEvent): void {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (step === 0) {
    return;
  }
  event.preventDefault();
  const items = Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR));
  const current = items.indexOf(document.activeElement as HTMLElement);
  items[(current + step + items.length) % items.length]?.focus();
}

export function fitTextareaHeight(element: HTMLTextAreaElement): void {
  element.style.height = 'auto';
  const border = element.offsetHeight - element.clientHeight;
  element.style.height = `${element.scrollHeight + border}px`;
}
