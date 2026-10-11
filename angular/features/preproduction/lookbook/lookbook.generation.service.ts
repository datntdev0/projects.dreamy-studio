import { inject, Injectable } from '@angular/core';
import { LookbookStoreService } from '@services/lookbook-store.service';

import { LookbookBusyKeys } from './lookbook.busy';
import { LookbookGenerateRequest, LookbookImage, LookbookImportSource } from './lookbook.models';
import { LookbookTarget } from './lookbook.models';
import { canGenerate, findTarget, referencePathOf } from './lookbook.rules';
import { LookbookService } from './lookbook.service';

type ImageSource = () => Promise<LookbookImage | null>;
type ImageFailureKey = 'lookbook.toast.generateFailed' | 'lookbook.toast.importFailed';

@Injectable({ providedIn: 'root' })
export class LookbookGenerationService {
  private readonly lookbook = inject(LookbookService);
  private readonly store = inject(LookbookStoreService);
  private readonly busy = new LookbookBusyKeys();

  isBusy(projectId: number, entryId: string, variantId: string): boolean {
    return this.busy.has(projectId, entryId, variantId);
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

  private attach(
    projectId: number,
    entryId: string,
    variantId: string,
    failureKey: ImageFailureKey,
    source: ImageSource,
  ): Promise<void> {
    const task = this.attachImage.bind(this, projectId, entryId, variantId, failureKey, source);
    return this.busy.run(projectId, entryId, variantId, task);
  }

  private async attachImage(
    projectId: number,
    entryId: string,
    variantId: string,
    failureKey: ImageFailureKey,
    source: ImageSource,
  ): Promise<void> {
    try {
      const image = await source();
      if (image) {
        this.lookbook.addVersion(projectId, entryId, variantId, image);
      }
    } catch (cause) {
      this.lookbook.fail(failureKey, cause);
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
