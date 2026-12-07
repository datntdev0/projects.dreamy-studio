import { inject, Injectable, signal } from '@angular/core';

import { LookbookGenerateRequest, LookbookImage, LookbookImportSource } from './lookbook.models';
import { LookbookTarget, LookbookVariantRef } from './lookbook.models';
import { canGenerate, findTarget, hasImage, missingRefs, referencePathOf } from './lookbook.rules';
import { LookbookService } from './lookbook.service';
import { LookbookStoreService } from './lookbook.store.service';

type ImageSource = () => Promise<LookbookImage | null>;

function busyKey(projectId: number, variantId: string): string {
  return `${projectId}:${variantId}`;
}

@Injectable({ providedIn: 'root' })
export class LookbookGenerationService {
  private readonly lookbook = inject(LookbookService);
  private readonly store = inject(LookbookStoreService);
  private readonly busy = signal<string[]>([]);
  private readonly batches = signal<number[]>([]);

  isBusy(projectId: number, variantId: string): boolean {
    return this.busy().includes(busyKey(projectId, variantId));
  }

  isBatching(projectId: number): boolean {
    return this.batches().includes(projectId);
  }

  generate(projectId: number, entryId: string, variantId: string): Promise<void> {
    const source = this.generateImage.bind(this, projectId, entryId, variantId);
    return this.attach(projectId, entryId, variantId, 'lookbook.toast.generateFailed', source);
  }

  upload(projectId: number, entryId: string, variantId: string): Promise<void> {
    const source = this.uploadImage.bind(this, projectId, entryId, variantId);
    return this.attach(projectId, entryId, variantId, 'lookbook.toast.importFailed', source);
  }

  importLibrary(
    projectId: number,
    entryId: string,
    variantId: string,
    imageId: number,
  ): Promise<void> {
    const source = this.importImage.bind(this, projectId, entryId, variantId, {
      kind: 'library',
      imageId,
    });
    return this.attach(projectId, entryId, variantId, 'lookbook.toast.importFailed', source);
  }

  async generateMissing(projectId: number): Promise<void> {
    if (this.isBatching(projectId)) {
      return;
    }
    this.batches.update((ids) => [...ids, projectId]);
    const kind = this.lookbook.viewOf(projectId).kind;
    for (const ref of missingRefs(this.lookbook.bookOf(projectId), kind)) {
      await this.generateIfReady(projectId, ref);
    }
    this.batches.update((ids) => ids.filter((id) => id !== projectId));
  }

  private async generateIfReady(projectId: number, ref: LookbookVariantRef): Promise<void> {
    const target = findTarget(this.lookbook.bookOf(projectId), ref.entryId, ref.variantId);
    if (target && !hasImage(target.variant) && canGenerate(target.entry, target.variant)) {
      await this.generate(projectId, ref.entryId, ref.variantId);
    }
  }

  private async attach(
    projectId: number,
    entryId: string,
    variantId: string,
    failureKey: 'lookbook.toast.generateFailed' | 'lookbook.toast.importFailed',
    source: ImageSource,
  ): Promise<void> {
    const key = busyKey(projectId, variantId);
    if (this.busy().includes(key)) {
      return;
    }
    this.busy.update((keys) => [...keys, key]);
    try {
      const image = await source();
      if (image) {
        this.lookbook.addVersion(projectId, entryId, variantId, image);
      }
    } catch (cause) {
      this.lookbook.fail(failureKey, cause);
    } finally {
      this.busy.update((keys) => keys.filter((item) => item !== key));
    }
  }

  private async generateImage(
    projectId: number,
    entryId: string,
    variantId: string,
  ): Promise<LookbookImage | null> {
    if (!this.canRun(projectId, entryId, variantId)) {
      return null;
    }
    this.lookbook.ensurePrompt(projectId, entryId, variantId);
    const target = findTarget(this.lookbook.bookOf(projectId), entryId, variantId);
    return target ? await this.store.generate(this.requestOf(projectId, target)) : null;
  }

  private async uploadImage(
    projectId: number,
    entryId: string,
    variantId: string,
  ): Promise<LookbookImage | null> {
    const path = await this.store.pick();
    return path ? this.importImage(projectId, entryId, variantId, { kind: 'file', path }) : null;
  }

  private importImage(
    projectId: number,
    entryId: string,
    variantId: string,
    source: LookbookImportSource,
  ): Promise<LookbookImage> {
    return this.store.import({ projectId, entryId, variantId, source });
  }

  private canRun(projectId: number, entryId: string, variantId: string): boolean {
    const target = findTarget(this.lookbook.bookOf(projectId), entryId, variantId);
    return target !== null && canGenerate(target.entry, target.variant);
  }

  private requestOf(projectId: number, target: LookbookTarget): LookbookGenerateRequest {
    const { entry, variant } = target;
    return {
      projectId,
      entryId: entry.id,
      variantId: variant.id,
      engine: this.lookbook.bookOf(projectId).engine,
      prompt: variant.prompt,
      referencePath: referencePathOf(entry, variant),
    };
  }
}
