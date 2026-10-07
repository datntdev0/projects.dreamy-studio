import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Chip } from '@components/chip';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { StorybookBeat, StorybookEntry } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { startOptions } from '../storybook.edit.rules';
import { StorybookContext } from '../storybook.models';
import { StorybookService } from '../storybook.service';

const NO_PLACE = '';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-editor',
  host: { 'data-testid': 'storybook-book-editor', class: 'contents' },
  imports: [Chip, Icon, Picker, CoreModule],
  templateUrl: './editor.component.html',
})
export class StorybookBookEditor {
  private readonly storybook = inject(StorybookService);
  private readonly language = inject(LanguageService);

  readonly ctx = input.required<StorybookContext>();
  readonly beat = input.required<StorybookBeat>();
  readonly noPlace = NO_PLACE;
  readonly cast = computed(this.buildCast.bind(this));
  readonly castOptions = computed(this.buildCastOptions.bind(this));
  readonly placeOptions = computed(this.buildPlaceOptions.bind(this));
  readonly startPickerOptions = computed(this.buildStartOptions.bind(this));
  readonly canSplit = computed(this.buildCanSplit.bind(this));
  readonly canRemove = computed(this.buildCanRemove.bind(this));

  changeSummary(summary: string): void {
    this.storybook.editBeat(this.ctx(), this.beat(), { summary });
  }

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
    this.storybook.editBeat(this.ctx(), this.beat(), { location: placeId || null });
  }

  addCast(entryId: string): void {
    const ids = this.beat().cast;
    if (entryId && !ids.includes(entryId)) {
      this.storybook.editBeat(this.ctx(), this.beat(), { characters: [...ids, entryId] });
    }
  }

  removeCast(entryId: string): void {
    const characters = this.beat().cast.filter((id) => id !== entryId);
    this.storybook.editBeat(this.ctx(), this.beat(), { characters });
  }

  split(): void {
    this.storybook.splitBeat(this.ctx(), this.beat());
  }

  remove(): void {
    this.storybook.removeBeat(this.ctx(), this.beat());
  }

  private entriesOf(kind: string): StorybookEntry[] {
    return Object.values(this.ctx().entries).filter((entry) => entry.kind === kind);
  }

  private buildCast(): StorybookEntry[] {
    const entries = this.ctx().entries;
    return this.beat().cast.flatMap((id) => entries[id] ?? []);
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

  private buildCanSplit(): boolean {
    const chapter = this.ctx().chapter;
    const beat = this.beat();
    const first = chapter?.blocks.findIndex((block) => block.id === beat.from) ?? -1;
    const last = chapter?.blocks.findIndex((block) => block.id === beat.to) ?? -1;
    return first >= 0 && last > first;
  }

  private buildCanRemove(): boolean {
    return (this.ctx().chapter?.beats.length ?? 0) > 1;
  }
}
