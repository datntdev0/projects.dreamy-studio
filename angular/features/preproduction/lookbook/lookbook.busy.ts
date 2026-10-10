import { signal } from '@angular/core';

function busyKey(projectId: number, variantId: string): string {
  return `${projectId}:${variantId}`;
}

export class LookbookBusyKeys {
  private readonly keys = signal<string[]>([]);

  has(projectId: number, variantId: string): boolean {
    return this.keys().includes(busyKey(projectId, variantId));
  }

  async run(projectId: number, variantId: string, task: () => Promise<void>): Promise<void> {
    const key = busyKey(projectId, variantId);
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
