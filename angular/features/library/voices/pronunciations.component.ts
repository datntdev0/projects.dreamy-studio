import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { SegmentOption, Segments } from '@components/segments';
import { LibraryVoice } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';

import { PronunciationDraft, PronunciationEntry } from '../library.pronunciations.models';
import { PronunciationPatch } from '../library.pronunciations.models';
import { EMPTY_DRAFT, hasConflict, isPronunciationScope } from '../library.pronunciations.rules';
import { otherVoiceCount, voiceScopeOptions } from '../library.pronunciations.rules';
import { LibraryPronunciationService } from '../library.pronunciations.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voices-pronunciations',
  imports: [Icon, Segments, CoreModule],
  templateUrl: './pronunciations.component.html',
  host: { 'data-testid': 'library-voices-pronunciations', class: 'block' },
})
export class LibraryVoicesPronunciations {
  readonly voice = input.required<LibraryVoice>();
  readonly pronunciations = inject(LibraryPronunciationService);
  private readonly languageService = inject(LanguageService);
  private readonly translate = this.languageService.translate.bind(this.languageService);
  readonly adding = signal(false);
  readonly busy = signal(false);
  readonly draft = signal<PronunciationDraft>(EMPTY_DRAFT);
  readonly expandedId = signal<number | null>(null);
  readonly entries = computed(this.buildEntries.bind(this));
  readonly duplicate = computed(this.isDuplicateDraft.bind(this));
  readonly canSubmit = computed(this.canSubmitDraft.bind(this));

  get scopes(): SegmentOption[] {
    return voiceScopeOptions(this.translate);
  }

  isExpanded(entry: PronunciationEntry): boolean {
    return this.expandedId() === entry.id;
  }

  isConflicting(entry: PronunciationEntry): boolean {
    return hasConflict(this.pronunciations.items(), entry);
  }

  sharedCount(entry: PronunciationEntry): number {
    return otherVoiceCount(entry, this.voice().id);
  }

  startAdd(): void {
    this.expandedId.set(null);
    this.adding.set(true);
  }

  cancelAdd(): void {
    this.adding.set(false);
    this.draft.set(EMPTY_DRAFT);
  }

  toggleExpanded(entry: PronunciationEntry): void {
    this.expandedId.set(this.isExpanded(entry) ? null : entry.id);
  }

  onDraftTerm(event: Event): void {
    this.patchDraft({ term: fieldValue(event) });
  }

  onDraftPronunciation(event: Event): void {
    this.patchDraft({ pronunciation: fieldValue(event) });
  }

  onDraftKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') void this.submit();
    if (event.key === 'Escape') this.cancelAdd();
  }

  async submit(): Promise<void> {
    if (!this.canSubmit() || this.busy()) return;
    this.busy.set(true);
    const created = await this.pronunciations.createForVoice(this.voice().id, this.draft());
    this.busy.set(false);
    if (created) this.cancelAdd();
  }

  textKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      (event.target as HTMLInputElement).blur();
    }
  }

  termBlur(entry: PronunciationEntry, event: Event): void {
    this.commitText(entry, 'term', event);
  }

  pronunciationBlur(entry: PronunciationEntry, event: Event): void {
    this.commitText(entry, 'pronunciation', event);
  }

  onNote(entry: PronunciationEntry, event: Event): void {
    this.save(entry, { note: fieldValue(event).trim() });
  }

  onCaseSensitive(entry: PronunciationEntry, event: Event): void {
    this.save(entry, { caseSensitive: fieldChecked(event) });
  }

  onEnabled(entry: PronunciationEntry, event: Event): void {
    this.save(entry, { enabled: fieldChecked(event) });
  }

  onScope(entry: PronunciationEntry, value: string): void {
    if (!isPronunciationScope(value) || value === entry.scope) return;
    this.save(entry, value === 'global' ? { scope: value } : this.voiceOnlyPatch());
  }

  remove(entry: PronunciationEntry): void {
    void this.pronunciations.confirmRemove(entry.id);
  }

  private commitText(entry: PronunciationEntry, key: 'term' | 'pronunciation', event: Event): void {
    const field = event.target as HTMLInputElement;
    const value = field.value.trim();
    if (!value || value === entry[key]) {
      field.value = entry[key];
      return;
    }
    this.save(entry, { [key]: value });
  }

  private patchDraft(change: Partial<PronunciationDraft>): void {
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  private save(entry: PronunciationEntry, patch: PronunciationPatch): void {
    void this.pronunciations.update(entry.id, patch);
  }

  private voiceOnlyPatch(): PronunciationPatch {
    return { scope: 'voices', voiceIds: [this.voice().id] };
  }

  private buildEntries(): PronunciationEntry[] {
    return this.pronunciations.forVoice(this.voice().id);
  }

  private isDuplicateDraft(): boolean {
    return this.pronunciations.isVoiceDuplicate(this.draft(), this.voice().id);
  }

  private canSubmitDraft(): boolean {
    return this.pronunciations.canCreateForVoice(this.draft(), this.voice().id);
  }
}
