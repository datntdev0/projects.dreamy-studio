import { signal, WritableSignal } from '@angular/core';

const DEFAULT_GRID_SIZE = 176;
const DEFAULT_GRID_RATIO = '16/9';
const MIN_GRID_SIZE = 110;
const MAX_GRID_SIZE = 360;
const GRID_RATIOS = ['1/1', '9/16', '16/9'];

function readGridSize(key: string): number {
  try {
    const value = Number(localStorage.getItem(key));
    const valid = Number.isFinite(value) && value >= MIN_GRID_SIZE && value <= MAX_GRID_SIZE;
    return valid ? value : DEFAULT_GRID_SIZE;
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
