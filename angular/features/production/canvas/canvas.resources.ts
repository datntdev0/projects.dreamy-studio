import { CanvasResourceSource, CanvasValue } from './canvas.models';

export interface CanvasResourceRef {
  source: CanvasResourceSource;
  id: number;
}

export interface CanvasResourceOption {
  ref: string;
  id: number;
  label: string;
  hint: string;
}

const SOURCES: CanvasResourceSource[] = ['image', 'voice', 'prompt'];
const REF_PATTERN = /^([a-z]+):(\d+)$/;

export function resourceRef(source: CanvasResourceSource, id: number): string {
  return `${source}:${id}`;
}

export function parseResourceRef(value: CanvasValue | undefined): CanvasResourceRef | null {
  const match = typeof value === 'string' ? REF_PATTERN.exec(value) : null;
  const source = match?.[1] as CanvasResourceSource | undefined;
  return match && source && SOURCES.includes(source) ? { source, id: Number(match[2]) } : null;
}

export function resourceOption(
  source: CanvasResourceSource,
  item: { id: number; name: string },
  hint: string,
): CanvasResourceOption {
  return { ref: resourceRef(source, item.id), id: item.id, label: item.name, hint };
}

export function matchesQuery(option: CanvasResourceOption, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return (
    !needle ||
    option.label.toLowerCase().includes(needle) ||
    option.hint.toLowerCase().includes(needle)
  );
}
