import { signal, WritableSignal } from '@angular/core';

const DEFAULT_GRID_SIZE = 176;
const DEFAULT_GRID_RATIO = '16/9';
const MIN_GRID_SIZE = 110;
const MAX_GRID_SIZE = 360;
const GRID_SIZES = [110, 140, 176, 220, 280, 360];
const GRID_RATIOS = ['1/1', '9/16', '16/9'];

export const GRID_LEVEL_MAX = GRID_SIZES.length - 1;

function distanceTo(size: number, level: number): number {
  return Math.abs(GRID_SIZES[level] - size);
}

export function gridLevel(size: number): number {
  let nearest = 0;
  for (let level = 1; level <= GRID_LEVEL_MAX; level++) {
    if (distanceTo(size, level) < distanceTo(size, nearest)) nearest = level;
  }
  return nearest;
}

export function gridSizeAt(level: number): number {
  return GRID_SIZES[Math.min(GRID_LEVEL_MAX, Math.max(0, Math.round(level)))];
}

function readGridSize(key: string): number {
  try {
    const value = Number(localStorage.getItem(key));
    const valid = Number.isFinite(value) && value >= MIN_GRID_SIZE && value <= MAX_GRID_SIZE;
    return valid ? gridSizeAt(gridLevel(value)) : DEFAULT_GRID_SIZE;
  } catch {
    return DEFAULT_GRID_SIZE;
  }
}

function readGridRatio(key: string): string {
  try {
    const value = localStorage.getItem(key);
    return value !== null && GRID_RATIOS.includes(value) ? value : DEFAULT_GRID_RATIO;
  } catch {
    return DEFAULT_GRID_RATIO;
  }
}

function writeGridPref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export class LibraryGrid {
  readonly size: WritableSignal<number>;
  readonly ratio: WritableSignal<string>;

  constructor(
    private readonly sizeKey: string,
    private readonly ratioKey: string,
  ) {
    this.size = signal(readGridSize(sizeKey));
    this.ratio = signal(readGridRatio(ratioKey));
  }

  setSize(value: number): void {
    this.size.set(value);
    writeGridPref(this.sizeKey, String(value));
  }

  setRatio(value: string): void {
    this.ratio.set(value);
    writeGridPref(this.ratioKey, value);
  }
}
