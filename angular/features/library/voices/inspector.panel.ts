import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { SettingsDialogsService } from '@features/settings/settings.dialogs.service';
import { LibraryVoice, VoicePatch } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';
import { formatIsoMinute } from '@shared/utils/format';

import { LibraryConfirmService } from '../library.confirm.service';
import { engineSection, voiceById, voiceGenderKey } from '../library.voices.rules';
import { voiceLanguageText, voiceSourceDetail, voiceSourceNameKey } from '../library.voices.rules';
import { LibraryVoiceService } from '../library.voices.service';
import { LibraryVoicesEngine } from './engine.component';
import { LibraryVoicesFields } from './fields.component';
import { LibraryVoicesPronunciations } from './pronunciations.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voices-inspector-panel',
  imports: [
    Icon,
    CoreModule,
    LibraryVoicesFields,
    LibraryVoicesEngine,
    LibraryVoicesPronunciations,
  ],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'library-voices-inspector-panel' },
})
export class LibraryVoicesInspectorPanel {
  readonly voiceId = input<number | undefined>();
  readonly voices = inject(LibraryVoiceService);
  private readonly settingsDialog = inject(SettingsDialogsService);
  private readonly confirms = inject(LibraryConfirmService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly translate = this.languageService.translate.bind(this.languageService);
  readonly voice = computed(this.resolveVoice.bind(this));

  ready(voice: LibraryVoice): boolean {
    return this.voices.isReady(voice);
  }

  engineName(voice: LibraryVoice): string {
    return this.voices.engineName(voice);
  }

  languageText(voice: LibraryVoice): string {
    return voiceLanguageText(voice.language, this.translate);
  }

  genderKey(voice: LibraryVoice): LanguageKey {
    return voiceGenderKey(voice.gender);
  }

  sourceName(voice: LibraryVoice): LanguageKey {
    return voiceSourceNameKey(voice.source);
  }

  sourceDetail(voice: LibraryVoice): string {
    return voiceSourceDetail(voice, this.translate, this.voices.engines());
  }

  createdAt(voice: LibraryVoice): string {
    return formatIsoMinute(voice.createdAt);
  }

  updatedAt(voice: LibraryVoice): string {
    return formatIsoMinute(voice.updatedAt);
  }

  nameKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      (event.target as HTMLInputElement).blur();
    }
  }

  nameBlur(voice: LibraryVoice, event: Event): void {
    const field = event.target as HTMLInputElement;
    const name = field.value.trim();
    if (!name || name === voice.name) {
      field.value = voice.name;
      return;
    }
    void this.save(voice, { name });
  }

  sampleChange(voice: LibraryVoice, event: Event): void {
    void this.save(voice, { sampleText: fieldValue(event) });
  }

  referenceTextChange(voice: LibraryVoice, event: Event): void {
    void this.save(voice, { referenceText: fieldValue(event) });
  }

  openSettings(voice: LibraryVoice): void {
    this.settingsDialog.openDialog(engineSection(voice.engineKind));
  }

  remove(voice: LibraryVoice): void {
    this.confirms.deleteVoices([voice.id]);
  }

  async save(voice: LibraryVoice, patch: VoicePatch): Promise<void> {
    try {
      await this.voices.update(voice.id, patch);
      this.toasts.show(this.translate('library.voice.toast.updated'));
    } catch {
      this.notifyFailure();
    }
  }

  private notifyFailure(): void {
    this.toasts.show(this.translate('library.voice.toast.failed'), 'danger');
  }

  private resolveVoice(): LibraryVoice | null {
    const id = this.voiceId();
    return id === undefined ? this.voices.selected() : voiceById(this.voices.items(), id);
  }
}
