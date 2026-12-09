import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class LookbookContextService {
  private readonly revisions = signal<Record<number, number>>({});

  revisionOf(projectId: number): number {
    return this.revisions()[projectId] ?? 0;
  }

  markSaved(projectId: number): void {
    this.revisions.update((revisions) => ({
      ...revisions,
      [projectId]: (revisions[projectId] ?? 0) + 1,
    }));
  }
}
