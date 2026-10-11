import { signal } from '@angular/core';

function busyKey(projectId: number, entryId: string, variantId: string): string {
  return `${projectId}:${entryId}:${variantId}`;
}

export class LookbookBusyKeys {
  private readonly keys = signal<string[]>([]);

  has(projectId: number, entryId: string, variantId: string): boolean {
    return this.keys().includes(busyKey(projectId, entryId, variantId));
  }

  async run(
    projectId: number,
    entryId: string,
    variantId: string,
    task: () => Promise<void>,
  ): Promise<void> {
    const key = busyKey(projectId, entryId, variantId);
    if (this.keys().includes(key)) {
      return;
    }
    this.keys.update((keys) => [...keys, key]);
    try {
      await task();
    } finally {
      this.keys.update((keys) => keys.filter((item) => item !== key));
    }
  }
}
