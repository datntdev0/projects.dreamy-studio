import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { commitInlineName } from '../lookbook.board';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookContext, LookbookEntry, LookbookVariant } from '../lookbook.models';
import { LookbookVersion } from '../lookbook.models';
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
  imports: [Icon, CoreModule],
  templateUrl: './variant.component.html',
})
export class LookbookBoardVariant {
  private readonly lookbook = inject(LookbookService);
  private readonly dialogs = inject(LookbookDialogsService);
  private readonly pickedNo = signal<number | null>(null);

  readonly ctx = input.required<LookbookContext>();
  readonly entry = input.required<LookbookEntry>();
  readonly variant = input.required<LookbookVariant>();
  readonly selected = computed(this.buildSelected.bind(this));
  readonly shown = computed(this.buildShown.bind(this));
  readonly removable = computed(this.buildRemovable.bind(this));
  readonly generatable = computed(this.buildGeneratable.bind(this));
  readonly baseImage = computed(this.buildBaseImage.bind(this));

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
    this.pickedNo.set(version.no);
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
    return base ? (activeVersion(base)?.image ?? null) : null;
  }

  private buildShown(): LookbookVersion | null {
    const picked = this.variant().versions.find((version) => version.no === this.pickedNo());
    return picked ?? activeVersion(this.variant());
  }
}
