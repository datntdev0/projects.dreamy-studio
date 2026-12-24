import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect } from '@angular/core';
import { inject, signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { SegmentOption, Segments } from '@components/segments';
import { LibrarySound, VoiceGender, VoiceReference } from '@services/models/library.models';
import { VoiceSource } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';
import { durationText, formatBytes } from '@shared/utils/format';

import { LibraryVoiceNotice } from '../_components/voice-notice.component';
import { LibraryDialogsService } from '../library.dialogs.service';
import { LibrarySoundService } from '../library.sounds.service';
import { LibraryVoiceCloudSearch } from '../library.voices.cloud';
import { VoiceDraft } from '../library.voices.models';
import { VoiceEngine, VoiceEngineGroup, VoicePreset } from '../library.voices.models';
import { VoicePresetFilter, VoiceReferenceFile } from '../library.voices.models';
import { VoiceReferenceMode } from '../library.voices.models';
import { VOICE_RECORDING_MAX_MS, VoiceRecorder } from '../library.voices.recorder';
import { buildVoiceReference, engineGroupKey, engineOptionText } from '../library.voices.rules';
import { VOICE_LANGUAGES, VOICE_REFERENCE_MODES, VOICE_SOURCES } from '../library.voices.rules';
import { engineSupportsSource, filterPresets, findEngine } from '../library.voices.rules';
import { firstReadyEngine, groupVoiceEngines, hasReadyEngine } from '../library.voices.rules';
import { isVoiceDraftValid, presetFilterOptions, presetMetaText } from '../library.voices.rules';
import { presetPreviewUrl, soundOptionText, supportedPreset } from '../library.voices.rules';
import { supportedVoiceSource, toVoiceInput } from '../library.voices.rules';
import { voiceGenderOptions, voiceLanguageText, voiceSourceKey } from '../library.voices.rules';
import { LibraryVoiceSamples } from '../library.voices.samples';
import { LibraryVoiceService } from '../library.voices.service';

const DEFAULT_LANGUAGE = VOICE_LANGUAGES[0];
const DEFAULT_GENDER: VoiceGender = 'female';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voice-dialog',
  imports: [Button, Icon, Picker, Segments, CoreModule, LibraryVoiceNotice],
  templateUrl: './voice.dialog.html',
  host: { 'data-testid': 'library-voice-dialog' },
})
export class LibraryVoiceDialog {
  private readonly dialogs = inject(LibraryDialogsService);
  private readonly voices = inject(LibraryVoiceService);
  private readonly sounds = inject(LibrarySoundService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly samples = inject(LibraryVoiceSamples);
  readonly cloudSearch = inject(LibraryVoiceCloudSearch);
  private readonly translate = this.languageService.translate.bind(this.languageService);
  readonly open = this.dialogs.createVoiceOpen;
  readonly name = signal('');
  readonly engineId = signal('');
  readonly requestedSource = signal<VoiceSource>('preset');
  readonly referenceMode = signal<VoiceReferenceMode>('library');
  readonly requestedPreset = signal('');
  readonly presetFilter = signal<VoicePresetFilter>('all');
  readonly referenceSoundId = signal<number | null>(null);
  readonly referenceText = signal('');
  readonly recorder = new VoiceRecorder();
  readonly consent = signal(false);
  readonly language = signal<string>(DEFAULT_LANGUAGE);
  readonly requestedGender = signal<VoiceGender | null>(null);
  readonly requestedQuery = signal<string | null>(null);
  readonly referenceFile = signal<VoiceReferenceFile | null>(null);
  readonly busy = signal(false);
  readonly presets = computed(this.buildPresets.bind(this));
  readonly visiblePresets = computed(this.buildVisiblePresets.bind(this));
  readonly presetFilterOptions = computed(this.buildPresetFilterOptions.bind(this));
  readonly selectedPreset = computed(this.buildSelectedPreset.bind(this));
  readonly preset = computed(this.buildPresetId.bind(this));
  readonly gender = computed(this.buildGender.bind(this));
  readonly languages = VOICE_LANGUAGES;
  readonly recordingLimit = durationText(VOICE_RECORDING_MAX_MS);
  readonly engineGroups = computed(this.buildEngineGroups.bind(this));
  readonly anyReady = computed(this.buildAnyReady.bind(this));
  readonly engine = computed(this.buildEngine.bind(this));
  readonly engineOptions = computed(this.buildEngineOptions.bind(this));
  readonly engineValue = computed(this.buildEngineValue.bind(this));
  readonly languageOptions = computed(this.buildLanguageOptions.bind(this));
  readonly source = computed(this.buildSource.bind(this));
  readonly reference = computed(this.buildReference.bind(this));
  readonly referenceOptions = computed(this.buildReferenceOptions.bind(this));
  readonly canSubmit = computed(this.buildCanSubmit.bind(this));
  readonly sourceOptions = computed(this.buildSourceOptions.bind(this));
  readonly genderOptions = computed(this.buildGenderOptions.bind(this));
  readonly soundItems = this.sounds.items;
  readonly soundOptions = computed(this.buildSoundOptions.bind(this));
  readonly soundValue = computed(this.buildSoundValue.bind(this));
  readonly searchable = computed(this.buildSearchable.bind(this));
  readonly searchQuery = computed(this.buildSearchQuery.bind(this));

  constructor() {
    effect(this.syncOpen.bind(this));
    effect(this.syncSearch.bind(this));
    inject(DestroyRef).onDestroy(this.recorder.discard.bind(this.recorder));
  }

  presetMeta(preset: VoicePreset): string {
    return presetMetaText(preset, this.translate);
  }

  isSamplePlaying(preset: VoicePreset): boolean {
    return this.samples.isPlaying(this.sampleUrl(preset));
  }

  sampleLabel(preset: VoicePreset): string {
    const key = this.isSamplePlaying(preset)
      ? 'library.voice.dialog.sample.stop'
      : 'library.voice.dialog.sample.play';
    return this.translate(key, { name: preset.name });
  }

  async toggleSample(preset: VoicePreset): Promise<void> {
    const played = await this.samples.toggle(this.sampleUrl(preset));
    if (!played) this.toasts.show(this.translate('library.voice.dialog.sample.failed'), 'danger');
  }

  sizeText(size: number): string {
    return formatBytes(size);
  }

  elapsedText(): string {
    return durationText(this.recorder.elapsedMs());
  }

  onName(event: Event): void {
    this.name.set(fieldValue(event));
  }

  onSearch(event: Event): void {
    this.requestedQuery.set(fieldValue(event));
  }

  onEngine(value: string): void {
    this.engineId.set(value);
    this.presetFilter.set('all');
    this.samples.stop();
    this.releaseRecorder();
  }

  onSource(value: string): void {
    this.requestedSource.set(value as VoiceSource);
    this.samples.stop();
    this.releaseRecorder();
  }

  onReferenceMode(value: string): void {
    this.referenceMode.set(value as VoiceReferenceMode);
    this.releaseRecorder();
  }

  async pickFile(): Promise<void> {
    const file = await this.voices.pickReferenceFile();
    if (file) this.referenceFile.set(file);
  }

  removeFile(): void {
    this.referenceFile.set(null);
  }

  startRecording(): void {
    void this.recorder.start();
  }

  stopRecording(): void {
    this.recorder.stop();
  }

  togglePlayback(): void {
    void this.recorder.togglePlayback();
  }

  discardRecording(): void {
    this.recorder.discard();
  }

  onPresetFilter(value: string): void {
    this.presetFilter.set(value as VoicePresetFilter);
  }

  selectPreset(id: string): void {
    this.requestedPreset.set(id);
    this.requestedGender.set(null);
  }

  onSound(value: string): void {
    this.referenceSoundId.set(value ? Number(value) : null);
  }

  onReferenceText(event: Event): void {
    this.referenceText.set(fieldValue(event));
  }

  onConsent(event: Event): void {
    this.consent.set(fieldChecked(event));
  }

  onLanguage(value: string): void {
    this.language.set(value);
  }

  onGender(value: string): void {
    this.requestedGender.set(value as VoiceGender);
  }

  close(): void {
    this.recorder.discard();
    this.samples.stop();
    this.cloudSearch.reset();
    this.dialogs.closeCreateVoice();
  }

  async submit(): Promise<void> {
    if (!this.canSubmit() || this.busy()) return;
    this.busy.set(true);
    try {
      const draft = this.draft();
      const preset = this.source() === 'preset' ? this.selectedPreset() : null;
      const input = toVoiceInput(draft, {
        language: preset?.language ?? this.language(),
        gender: this.gender(),
      });
      const voice = await this.voices.create(input);
      this.voices.select(voice.id);
      this.close();
      if (this.isSearchedPreset(preset)) void this.voices.togglePreview(voice.id);
    } catch {
      this.toasts.show(this.translate('library.voice.toast.failed'), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private isSearchedPreset(preset: VoicePreset | null): boolean {
    return this.searchable() && preset !== null;
  }

  private buildSearchable(): boolean {
    return this.engine()?.searchable ?? false;
  }

  private buildSearchQuery(): string {
    return this.requestedQuery() ?? this.name();
  }

  private syncSearch(): void {
    const open = this.open();
    const engine = this.engine();
    const query = this.searchQuery();
    const active =
      open && engine?.searchable === true && engine.ready && this.source() === 'preset';
    untracked(this.applySearch.bind(this, active, engine?.id ?? '', query));
  }

  private applySearch(active: boolean, engineId: string, query: string): void {
    if (!active) {
      this.cloudSearch.reset();
      return;
    }
    this.cloudSearch.schedule(engineId, query);
  }

  private draft(): VoiceDraft {
    return {
      name: this.name(),
      engine: this.engine(),
      source: this.source(),
      preset: this.preset(),
      reference: this.reference(),
      referenceText: this.referenceText(),
      consent: this.consent(),
    };
  }

  private buildEngineGroups(): VoiceEngineGroup[] {
    return groupVoiceEngines(this.voices.engines());
  }

  private buildAnyReady(): boolean {
    return hasReadyEngine(this.voices.engines());
  }

  private buildEngine(): VoiceEngine | null {
    const engines = this.voices.engines();
    return findEngine(engines, this.engineId()) ?? firstReadyEngine(engines);
  }

  private buildEngineOptions(): PickerOption[] {
    return this.engineGroups().flatMap(this.toEngineGroupOptions.bind(this));
  }

  private toEngineGroupOptions(group: VoiceEngineGroup): PickerOption[] {
    const label = this.translate(engineGroupKey(group.kind));
    return group.engines.map(this.toEngineOption.bind(this, label));
  }

  private toEngineOption(group: string, engine: VoiceEngine): PickerOption {
    return {
      value: engine.id,
      label: engineOptionText(engine, this.translate),
      disabled: !engine.ready,
      group,
    };
  }

  private buildEngineValue(): string {
    return this.engine()?.id ?? '';
  }

  private buildLanguageOptions(): PickerOption[] {
    return toPickerOptions(this.languages, this.languageText.bind(this));
  }

  private languageText(code: string): string {
    return voiceLanguageText(code, this.translate);
  }

  private buildSoundOptions(): PickerOption[] {
    const placeholder = this.translate('library.voice.dialog.soundPlaceholder');
    return [{ value: '', label: placeholder }, ...this.soundItems().map(this.toSoundOption)];
  }

  private toSoundOption(sound: LibrarySound): PickerOption {
    return { value: String(sound.id), label: soundOptionText(sound) };
  }

  private buildSoundValue(): string {
    const id = this.referenceSoundId();
    return id === null ? '' : String(id);
  }

  private buildSource(): VoiceSource {
    return supportedVoiceSource(this.engine(), this.requestedSource());
  }

  private buildPresets(): VoicePreset[] {
    if (this.searchable()) return this.cloudSearch.results();
    return this.engine()?.presets ?? [];
  }

  private buildVisiblePresets(): VoicePreset[] {
    return filterPresets(this.presets(), this.presetFilter());
  }

  private buildPresetFilterOptions(): SegmentOption[] {
    return presetFilterOptions(this.presets(), this.translate);
  }

  private sampleUrl(preset: VoicePreset): string {
    return presetPreviewUrl(this.engine()?.id ?? '', preset);
  }

  private buildSelectedPreset(): VoicePreset | null {
    const engine = this.engine();
    if (!this.searchable() || !engine) return supportedPreset(engine, this.requestedPreset());
    return supportedPreset({ ...engine, presets: this.presets() }, this.requestedPreset());
  }

  private buildPresetId(): string {
    return this.selectedPreset()?.id ?? '';
  }

  private buildGender(): VoiceGender {
    const requested = this.requestedGender();
    if (requested) return requested;
    const preset = this.source() === 'preset' ? this.selectedPreset() : null;
    return preset?.gender ?? DEFAULT_GENDER;
  }

  private buildReference(): VoiceReference | null {
    return buildVoiceReference({
      mode: this.referenceMode(),
      soundId: this.referenceSoundId(),
      file: this.referenceFile(),
      recording: this.recorder.recording(),
    });
  }

  private buildReferenceOptions(): SegmentOption[] {
    return VOICE_REFERENCE_MODES.map(this.toReferenceOption.bind(this));
  }

  private toReferenceOption(mode: VoiceReferenceMode): SegmentOption {
    return { value: mode, label: this.translate(`library.voice.dialog.reference.${mode}`) };
  }

  private releaseRecorder(): void {
    if (this.source() !== 'clone' || this.referenceMode() !== 'record') this.recorder.discard();
  }

  private buildCanSubmit(): boolean {
    return isVoiceDraftValid(this.draft());
  }

  private buildSourceOptions(): SegmentOption[] {
    return VOICE_SOURCES.map(this.toSourceOption.bind(this, this.engine()));
  }

  private buildGenderOptions(): SegmentOption[] {
    return voiceGenderOptions(this.translate);
  }

  private toSourceOption(engine: VoiceEngine | null, source: VoiceSource): SegmentOption {
    return {
      value: source,
      label: this.translate(voiceSourceKey(source)),
      disabled: !engineSupportsSource(engine, source),
    };
  }

  private syncOpen(): void {
    untracked(this.applyOpen.bind(this, this.open()));
  }

  private applyOpen(open: boolean): void {
    this.recorder.discard();
    this.samples.stop();
    if (!open) return;
    this.reset();
    void this.sounds.ensureLoaded();
  }

  private reset(): void {
    this.name.set('');
    this.engineId.set('');
    this.requestedSource.set('preset');
    this.referenceMode.set('library');
    this.referenceFile.set(null);
    this.requestedQuery.set(null);
    this.requestedPreset.set('');
    this.presetFilter.set('all');
    this.referenceSoundId.set(null);
    this.referenceText.set('');
    this.consent.set(false);
    this.language.set(DEFAULT_LANGUAGE);
    this.requestedGender.set(null);
    this.busy.set(false);
  }
}
