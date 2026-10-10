import { inject, Injectable } from '@angular/core';
import { LookbookStoreService } from '@services/lookbook-store.service';

import { LookbookBusyKeys } from './lookbook.busy';
import { findTarget } from './lookbook.rules';
import { LookbookService } from './lookbook.service';

@Injectable({ providedIn: 'root' })
export class LookbookRandomService {
  private readonly lookbook = inject(LookbookService);
  private readonly store = inject(LookbookStoreService);
  private readonly busy = new LookbookBusyKeys();

  isBusy(projectId: number, variantId: string): boolean {
    return this.busy.has(projectId, variantId);
  }

  randomize(projectId: number, entryId: string, variantId: string): Promise<void> {
    const task = this.describe.bind(this, projectId, entryId, variantId);
    return this.busy.run(projectId, variantId, task);
  }

  private async describe(projectId: number, entryId: string, variantId: string): Promise<void> {
    try {
      const description = await this.store.random({ projectId, entryId, variantId });
      this.apply(projectId, entryId, variantId, description);
    } catch (cause) {
      this.lookbook.fail('lookbook.toast.randomFailed', cause);
    }
  }

  private apply(projectId: number, entryId: string, variantId: string, description: string): void {
    const target = findTarget(this.lookbook.bookOf(projectId), entryId, variantId);
    if (!target) {
      return;
    }
    if (target.variant.base) {
      this.lookbook.setDescription(projectId, entryId, description);
    } else {
      this.lookbook.setVariantDescription(projectId, entryId, variantId, description);
    }
  }
}
