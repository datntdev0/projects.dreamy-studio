import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { LookbookImagePipe } from '../_components/image.pipe';
import { commitInlineName } from '../lookbook.board';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookGenerationService } from '../lookbook.generation.service';
import { LookbookContext, LookbookEntry, LookbookVariant } from '../lookbook.models';
import { LookbookVersion } from '../lookbook.models';
import { LookbookRandomService } from '../lookbook.random.service';
import { activeVersion, baseOf, canGenerate } from '../lookbook.rules';
import { LookbookService } from '../lookbook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-board-variant',
  host: {
    'data-testid': 'lookbook-board-variant',
    '(focusin)': 'select()',
    '(click)': 'select()',
    class: 'contents',
  },
  imports: [Icon, CoreModule, LookbookImagePipe],
  templateUrl: './variant.component.html',
})
export class LookbookBoardVariant {
  private readonly lookbook = inject(LookbookService);
  private readonly dialogs = inject(LookbookDialogsService);
  private readonly generation = inject(LookbookGenerationService);
  private readonly random = inject(LookbookRandomService);

  readonly ctx = input.required<LookbookContext>();
  readonly entry = input.required<LookbookEntry>();
  readonly variant = input.required<LookbookVariant>();
  readonly selected = computed(this.buildSelected.bind(this));
  readonly shown = computed(this.buildShown.bind(this));
  readonly removable = computed(this.buildRemovable.bind(this));
  readonly generatable = computed(this.buildGeneratable.bind(this));
  readonly baseImage = computed(this.buildBaseImage.bind(this));
  readonly busy = computed(this.buildBusy.bind(this));
  readonly rolling = computed(this.buildRolling.bind(this));

  select(): void {
    this.lookbook.selectVariant(this.ctx().projectId, this.variant().id);
  }

  rename(input: HTMLInputElement): void {
    const name = commitInlineName(input, this.variant().name);
    if (name) {
      this.lookbook.renameVariant(this.ctx().projectId, this.entry().id, this.variant().id, name);
    }
  }

  setPrompt(prompt: string): void {
    this.lookbook.setVariantPrompt(
      this.ctx().projectId,
      this.entry().id,
      this.variant().id,
      prompt,
    );
  }

  buildPrompt(): void {
    this.lookbook.buildPrompt(this.ctx().projectId, this.entry().id, this.variant().id);
  }

  remove(): void {
    this.lookbook.removeVariant(this.ctx().projectId, this.entry().id, this.variant().id);
  }

  pick(version: LookbookVersion): void {
    this.lookbook.pickVersion(this.ctx().projectId, this.entry().id, this.variant().id, version.no);
  }

  generate(): void {
    void this.generation.generate(this.ctx().projectId, this.entry().id, this.variant().id);
  }

  randomize(): void {
    void this.random.randomize(this.ctx().projectId, this.entry().id, this.variant().id);
  }

  upload(): void {
    void this.generation.upload(this.ctx().projectId, this.entry().id, this.variant().id);
  }

  pickFromLibrary(): void {
    this.dialogs.openLibrary({
      projectId: this.ctx().projectId,
      entryId: this.entry().id,
      variantId: this.variant().id,
    });
  }

  preview(): void {
    this.dialogs.openPreview({
      projectId: this.ctx().projectId,
      entryId: this.entry().id,
      variantId: this.variant().id,
    });
  }

  private buildSelected(): boolean {
    return this.ctx().variant?.id === this.variant().id;
  }

  private buildRemovable(): boolean {
    return !this.variant().base && this.entry().variants.length > 1;
  }

  private buildGeneratable(): boolean {
    return canGenerate(this.entry(), this.variant());
  }

  private buildBaseImage(): string | null {
    const base = this.variant().base ? null : baseOf(this.entry());
    return base ? (activeVersion(base)?.path ?? null) : null;
  }

  private buildShown(): LookbookVersion | null {
    return activeVersion(this.variant());
  }

  private buildBusy(): boolean {
    return this.generation.isBusy(this.ctx().projectId, this.entry().id, this.variant().id);
  }

  private buildRolling(): boolean {
    return this.random.isBusy(this.ctx().projectId, this.entry().id, this.variant().id);
  }
}
