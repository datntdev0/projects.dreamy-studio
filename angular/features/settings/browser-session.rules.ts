import { LanguageKey } from '@shared/language/language.models';

import { DownloadState } from './backend.models';
import { BrowserSessionStatus, BrowserSessionView } from './browser-session.models';

export type BrowserSessionTone =
  'default' | 'primary' | 'running' | 'success' | 'warning' | 'danger' | 'info';

type BadgeSpec = [BrowserSessionTone, LanguageKey];

const RUNTIME_BADGES: Record<Exclude<DownloadState, 'installed'>, BadgeSpec> = {
  none: ['warning', 'settings.cloud.browser.status.runtimeMissing'],
  downloading: ['running', 'settings.cloud.browser.status.installing'],
  error: ['danger', 'settings.cloud.browser.status.installFailed'],
};

const STATUS_BADGES: Record<BrowserSessionStatus, BadgeSpec> = {
  none: ['default', 'settings.cloud.browser.status.notConnected'],
  checking: ['running', 'settings.cloud.browser.status.checking'],
  signedIn: ['success', 'settings.cloud.browser.status.signedIn'],
  signedOut: ['warning', 'settings.cloud.browser.status.signedOut'],
  error: ['danger', 'settings.cloud.browser.status.error'],
};

const STATUS_MODES: Record<BrowserSessionStatus, string> = {
  none: 'is-missing',
  checking: '',
  signedIn: 'is-ready',
  signedOut: 'is-login',
  error: 'is-error',
};

const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

export function isRuntimeReady(view: BrowserSessionView): boolean {
  return view.runtime.state === 'installed';
}

export function hasSession(view: BrowserSessionView): boolean {
  return view.running || view.status === 'signedIn' || view.status === 'signedOut';
}

function badgeOf(view: BrowserSessionView): BadgeSpec {
  const state = view.runtime.state;
  return state === 'installed' ? STATUS_BADGES[view.status] : RUNTIME_BADGES[state];
}

export function sessionTone(view: BrowserSessionView): BrowserSessionTone {
  return badgeOf(view)[0];
}

export function sessionStatusKey(view: BrowserSessionView): LanguageKey {
  return badgeOf(view)[1];
}

export function sessionMode(view: BrowserSessionView): string {
  return isRuntimeReady(view) ? STATUS_MODES[view.status] : 'is-missing';
}

export function relativeTime(ms: number, now: number, locale: string): string {
  const elapsed = ms - now;
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const unit = RELATIVE_UNITS.find((item) => Math.abs(elapsed) >= item[1]);
  if (!unit) {
    return format.format(0, 'minute');
  }
  return format.format(Math.round(elapsed / unit[1]), unit[0]);
}
