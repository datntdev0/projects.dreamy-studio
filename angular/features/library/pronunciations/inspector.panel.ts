import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { SegmentOption, Segments } from '@components/segments';
import { LibraryVoice } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';

import { LibraryVoiceAvatar } from '../_components/voice-avatar.component';
import { PronunciationEntry, PronunciationPatch } from '../library.pronunciations.models';
import { entryById, filterVoices, hasConflict } from '../library.pronunciations.rules';
import { isPronunciationScope, scopeOptions } from '../library.pronunciations.rules';
import { LibraryPronunciationService } from '../library.pronunciations.service';
import { voiceLanguageText } from '../library.voices.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-pronunciations-inspector-panel',
  imports: [Icon, Segments, CoreModule, LibraryVoiceAvatar],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'library-pronunciations-inspector-panel' },
})
export class LibraryPronunciationsInspectorPanel {
  readonly entryId = input<number | undefined>();
  readonly pronunciations = inject(LibraryPronunciationService);
  private readonly languageService = inject(LanguageService);
  private readonly translate = this.languageService.translate.bind(this.languageService);
  readonly voiceQuery = signal('');
  readonly entry = computed(this.resolveEntry.bind(this));
  readonly voiceRows = computed(this.buildVoiceRows.bind(this));
  readonly conflict = computed(this.detectConflict.bind(this));

  get scopes(): SegmentOption[] {
    return scopeOptions(this.translate);
  }

  isChosen(entry: PronunciationEntry, voice: LibraryVoice): boolean {
    return entry.voiceIds.includes(voice.id);
  }

  languageText(voice: LibraryVoice): string {
    return voiceLanguageText(voice.language, this.translate);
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
    if (isPronunciationScope(value)) this.save(entry, { scope: value });
  }

  onVoiceQuery(event: Event): void {
    this.voiceQuery.set(fieldValue(event));
  }

  toggleVoice(entry: PronunciationEntry, voice: LibraryVoice): void {
    void this.pronunciations.toggleVoice(entry.id, voice.id);
  }

  selectAllVoices(entry: PronunciationEntry): void {
    this.save(entry, { voiceIds: this.pronunciations.voices().map((voice) => voice.id) });
  }

  clearVoices(entry: PronunciationEntry): void {
    this.save(entry, { voiceIds: [] });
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

  private save(entry: PronunciationEntry, patch: PronunciationPatch): void {
    void this.pronunciations.update(entry.id, patch);
  }

  private resolveEntry(): PronunciationEntry | null {
    const id = this.entryId();
    return id === undefined
      ? this.pronunciations.selected()
      : entryById(this.pronunciations.items(), id);
  }

  private buildVoiceRows(): LibraryVoice[] {
    return filterVoices(this.pronunciations.voices(), this.voiceQuery());
  }

  private detectConflict(): boolean {
    const entry = this.entry();
    return entry !== null && hasConflict(this.pronunciations.items(), entry);
  }
}
