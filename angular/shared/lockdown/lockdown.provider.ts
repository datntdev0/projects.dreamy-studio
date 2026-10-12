import { DOCUMENT } from '@angular/common';
import { EnvironmentProviders, inject, isDevMode, provideAppInitializer } from '@angular/core';

const INSPECTOR_SHORTCUT_KEYS = new Set(['c', 'i', 'j']);
const SOURCE_SHORTCUT_KEY = 'u';

export function provideLockdown(): EnvironmentProviders {
  return provideAppInitializer(initLockdown);
}

function blockContextMenu(event: MouseEvent): void {
  event.preventDefault();
}

function blockInspectorShortcut(event: KeyboardEvent): void {
  if (isInspectorShortcut(event)) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

function initLockdown(): void {
  const document = inject(DOCUMENT);
  document.addEventListener('contextmenu', blockContextMenu);
  if (!isDevMode()) {
    document.addEventListener('keydown', blockInspectorShortcut, true);
  }
}

function isInspectorShortcut(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  const modifier = event.ctrlKey || event.metaKey;
  if (event.key === 'F12') {
    return true;
  }
  if (modifier && (event.shiftKey || event.altKey) && INSPECTOR_SHORTCUT_KEYS.has(key)) {
    return true;
  }
  return modifier && key === SOURCE_SHORTCUT_KEY;
}
