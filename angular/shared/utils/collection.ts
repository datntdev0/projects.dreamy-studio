export interface Identified {
  id: number;
}

export function replaceById<T extends Identified>(items: T[], next: T): T[] {
  return items.map((item) => (item.id === next.id ? next : item));
}

export function withoutIds<T extends Identified>(items: T[], ids: Set<number>): T[] {
  return items.filter((item) => !ids.has(item.id));
}

export function withoutKeys<V>(record: Record<number, V>, ids: Set<number>): Record<number, V> {
  const entries = Object.entries(record).filter(([key]) => !ids.has(Number(key)));
  return Object.fromEntries(entries) as Record<number, V>;
}

export function pickByIds<T extends Identified>(items: T[], ids: number[]): T[] {
  const picked = new Set(ids);
  return items.filter((item) => picked.has(item.id));
}

export interface Keyed {
  id: string | number;
}

export function updateById<T extends Keyed>(
  items: T[],
  id: Keyed['id'],
  update: (item: T) => T,
): T[] {
  return items.map((item) => (item.id === id ? update(item) : item));
}

export function patchById<T extends Keyed>(items: T[], id: Keyed['id'], change: Partial<T>): T[] {
  return items.map((item) => (item.id === id ? { ...item, ...change } : item));
}

export function withoutValue<T>(values: T[], value: T): T[] {
  return values.filter((item) => item !== value);
}

export function withValueLast<T>(values: T[], value: T): T[] {
  return [...withoutValue(values, value), value];
}

export function toggleValue<T>(values: T[], value: T): T[] {
  return values.includes(value) ? withoutValue(values, value) : [...values, value];
}
