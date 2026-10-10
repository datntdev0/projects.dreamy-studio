import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { StorybookBeat, StorybookEntry } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { lookRow, startOptions, withoutVariant, withVariant } from '../storybook.edit.rules';
import { StorybookContext, StorybookLookRow } from '../storybook.models';
import { StorybookService } from '../storybook.service';

const NO_PLACE = '';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-editor',
  host: { 'data-testid': 'storybook-book-editor', class: 'contents' },
  imports: [Icon, Picker, CoreModule],
  templateUrl: './editor.component.html',
})
export class StorybookBookEditor {
  private readonly storybook = inject(StorybookService);
  private readonly language = inject(LanguageService);

  readonly ctx = input.required<StorybookContext>();
  readonly beat = input.required<StorybookBeat>();
  readonly noPlace = NO_PLACE;
  readonly castRows = computed(this.buildCastRows.bind(this));
  readonly placeRow = computed(this.buildPlaceRow.bind(this));
  readonly castOptions = computed(this.buildCastOptions.bind(this));
  readonly placeOptions = computed(this.buildPlaceOptions.bind(this));
  readonly startPickerOptions = computed(this.buildStartOptions.bind(this));

  changeShot(shot: string): void {
    this.storybook.editBeat(this.ctx(), this.beat(), { shot });
  }

  changePrompt(prompt: string): void {
    this.storybook.editBeat(this.ctx(), this.beat(), { prompt });
  }

  changeStart(blockId: string): void {
    this.storybook.moveBeatStart(this.ctx(), this.beat(), blockId);
  }

  changePlace(placeId: string): void {
    const beat = this.beat();
    this.storybook.editBeat(this.ctx(), beat, {
      location: placeId || null,
      variants: withoutVariant(beat.variants, beat.place),
    });
  }

  changeVariant(entryId: string, variantId: string): void {
    const variants = withVariant(this.beat().variants, entryId, variantId);
    this.storybook.editBeat(this.ctx(), this.beat(), { variants });
  }

  addCast(entryId: string): void {
    const ids = this.beat().cast;
    if (entryId && !ids.includes(entryId)) {
      this.storybook.editBeat(this.ctx(), this.beat(), { characters: [...ids, entryId] });
    }
  }

  removeCast(entryId: string): void {
    const beat = this.beat();
    this.storybook.editBeat(this.ctx(), beat, {
      characters: beat.cast.filter((id) => id !== entryId),
      variants: withoutVariant(beat.variants, entryId),
    });
  }

  private entriesOf(kind: string): StorybookEntry[] {
    return Object.values(this.ctx().entries).filter((entry) => entry.kind === kind);
  }

  private buildCastRows(): StorybookLookRow[] {
    const entries = this.ctx().entries;
    const beat = this.beat();
    return beat.cast.flatMap((id) => (entries[id] ? [lookRow(entries[id], beat.variants)] : []));
  }

  private buildPlaceRow(): StorybookLookRow | null {
    const beat = this.beat();
    const entry = beat.place ? this.ctx().entries[beat.place] : undefined;
    return entry ? lookRow(entry, beat.variants) : null;
  }

  private buildCastOptions(): PickerOption[] {
    const taken = new Set(this.beat().cast);
    return this.entriesOf('character')
      .filter((entry) => !taken.has(entry.id))
      .map((entry) => ({ value: entry.id, label: entry.name }));
  }

  private buildPlaceOptions(): PickerOption[] {
    const none = { value: NO_PLACE, label: this.language.translate('storybook.edit.noPlace') };
    return [none, ...this.entriesOf('location').map((e) => ({ value: e.id, label: e.name }))];
  }

  private buildStartOptions(): PickerOption[] {
    const chapter = this.ctx().chapter;
    const options = chapter ? startOptions(chapter, this.beat().no) : [];
    return options.map((option) => ({ value: option.id, label: option.label }));
  }
}
