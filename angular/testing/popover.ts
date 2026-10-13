const POPOVER_METHODS = ['hidePopover', 'showPopover', 'togglePopover'] as const;

function ignorePopover(): void {
  return;
}

export function supportPopovers(): void {
  for (const method of POPOVER_METHODS) {
    if (typeof HTMLElement.prototype[method] !== 'function') {
      Object.defineProperty(HTMLElement.prototype, method, {
        configurable: true,
        value: ignorePopover,
      });
    }
  }
}
