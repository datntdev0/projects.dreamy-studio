import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_LANGUAGE = 'en-US';

const here = dirname(fileURLToPath(import.meta.url));

export const playwrightRoot = resolve(here, '..');
export const repoRoot = resolve(playwrightRoot, '..');
export const claudeShimFile = join(here, 'claude-shim.ts');
export const manifestFile = join(repoRoot, 'desktop', 'setup.manifest.json');
export const defaultExecutable = join(
  repoRoot,
  '_output',
  'desktop',
  'target',
  'debug',
  'dreamy-studio.exe',
);

export function appExecutable(): string {
  return process.env['DREAMY_EXE'] ?? defaultExecutable;
}

export function appLanguage(): string {
  return process.env['DREAMY_LANG'] ?? DEFAULT_LANGUAGE;
}
