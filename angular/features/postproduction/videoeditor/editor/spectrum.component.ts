import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderClip, EncoderSpectrum } from '@services/models/encoder.models';
import { EncoderSpectrumDisplay, EncoderSpectrumSide } from '@services/models/encoder.models';
import { EncoderTrack } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldChecked, fieldValue, setFieldValue } from '@shared/utils/dom';

import { trackCodes } from '../encoder.rules';
import { EncoderService } from '../encoder.service';
import { defaultSpectrum, EncoderSpectrumColorField } from '../encoder.spectrum';
import { EncoderSpectrumLimit } from '../encoder.spectrum';
import { EncoderSpectrumFlagField, EncoderSpectrumNumberField } from '../encoder.spectrum';
import { patchSpectrum, resetSpectrum, SPECTRUM_COLOR_FLAGS } from '../encoder.spectrum';
import { SPECTRUM_DISPLAY_CONTROLS, SPECTRUM_DISPLAYS } from '../encoder.spectrum';
import { SPECTRUM_FREQUENCY_CONTROLS, SPECTRUM_HUE_CONTROLS } from '../encoder.spectrum';
import { SPECTRUM_LIMITS, SPECTRUM_PATH_FLAGS, SPECTRUM_SIDES } from '../encoder.spectrum';
import { SPECTRUM_SOURCE_CONTROLS, SPECTRUM_SOURCE_FLAGS } from '../encoder.spectrum';

interface AudioTrackOption {
  id: string;
  label: string;
}

interface SpectrumPoint {
  x: EncoderSpectrumNumberField;
  y: EncoderSpectrumNumberField;
  labelKey: LanguageKey;
  polarKey: LanguageKey;
}

interface SpectrumColor {
  field: EncoderSpectrumColorField;
  labelKey: LanguageKey;
}

const POINTS: SpectrumPoint[] = [
  {
    x: 'startX',
    y: 'startY',
    labelKey: 'encoder.spectrum.startPoint',
    polarKey: 'encoder.spectrum.center',
  },
  {
    x: 'endX',
    y: 'endY',
    labelKey: 'encoder.spectrum.endPoint',
    polarKey: 'encoder.spectrum.endPoint',
  },
];

const COLORS: SpectrumColor[] = [
  { field: 'insideColor', labelKey: 'encoder.spectrum.insideColor' },
  { field: 'outsideColor', labelKey: 'encoder.spectrum.outsideColor' },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-spectrum',
  host: { 'data-testid': 'encoder-editor-spectrum', class: 'contents' },
  imports: [Icon, CoreModule, NgTemplateOutlet],
  templateUrl: './spectrum.component.html',
})
export class EncoderEditorSpectrum {
  private readonly encoder = inject(EncoderService);

  readonly projectId = input.required<number>();
  readonly clip = input.required<EncoderClip>();
  readonly locked = input(false);
  readonly spectrum = computed(this.buildSpectrum.bind(this));
  readonly audioTracks = computed(this.buildAudioTracks.bind(this));
  readonly linked = computed(this.buildLinked.bind(this));
  readonly limits = SPECTRUM_LIMITS;
  readonly points = POINTS;
  readonly colors = COLORS;
  readonly sourceControls = SPECTRUM_SOURCE_CONTROLS;
  readonly frequencyControls = SPECTRUM_FREQUENCY_CONTROLS;
  readonly displayControls = SPECTRUM_DISPLAY_CONTROLS;
  readonly hueControls = SPECTRUM_HUE_CONTROLS;
  readonly sourceFlags = SPECTRUM_SOURCE_FLAGS;
  readonly pathFlags = SPECTRUM_PATH_FLAGS;
  readonly colorFlags = SPECTRUM_COLOR_FLAGS;
  readonly displays = SPECTRUM_DISPLAYS;
  readonly sides = SPECTRUM_SIDES;

  numberOf(field: EncoderSpectrumNumberField): number {
    return this.spectrum()[field];
  }

  flagOf(field: EncoderSpectrumFlagField): boolean {
    return this.spectrum()[field];
  }

  limitOf(field: EncoderSpectrumNumberField): EncoderSpectrumLimit {
    return SPECTRUM_LIMITS[field];
  }

  setTrack(event: Event): void {
    this.patch({ trackId: fieldValue(event) });
  }

  setNumber(field: EncoderSpectrumNumberField, event: Event): void {
    this.apply(event, field, { [field]: Number(fieldValue(event)) });
  }

  setFlag(field: EncoderSpectrumFlagField, event: Event): void {
    this.patch({ [field]: fieldChecked(event) });
  }

  setColor(field: EncoderSpectrumColorField, event: Event): void {
    this.apply(event, field, { [field]: fieldValue(event) });
  }

  setDisplay(display: EncoderSpectrumDisplay): void {
    this.patch({ display });
  }

  setSide(side: EncoderSpectrumSide): void {
    this.patch({ side });
  }

  reset(): void {
    this.commit(resetSpectrum(this.spectrum()));
  }

  beginSlide(): void {
    this.encoder.beginEdit(this.projectId());
  }

  endSlide(): void {
    this.encoder.endDrag(this.projectId());
  }

  private apply(
    event: Event,
    field: EncoderSpectrumNumberField | EncoderSpectrumColorField,
    patch: Partial<EncoderSpectrum>,
  ): void {
    const next = patchSpectrum(this.spectrum(), patch);
    setFieldValue(event, String(next[field]));
    this.commit(next);
  }

  private patch(patch: Partial<EncoderSpectrum>): void {
    this.commit(patchSpectrum(this.spectrum(), patch));
  }

  private commit(spectrum: EncoderSpectrum): void {
    this.encoder.updateClip(this.projectId(), this.clip().id, { spectrum });
  }

  private buildSpectrum(): EncoderSpectrum {
    return this.clip().spectrum ?? defaultSpectrum(this.audioTracks()[0]?.id ?? '');
  }

  private buildAudioTracks(): AudioTrackOption[] {
    const tracks = this.encoder.timelineOf(this.projectId())?.tracks ?? [];
    const codes = trackCodes(tracks);
    const options: AudioTrackOption[] = [];
    tracks.forEach(pushAudioOption.bind(null, options, codes));
    return options;
  }

  private buildLinked(): boolean {
    return this.audioTracks().some(hasOptionId.bind(null, this.spectrum().trackId));
  }
}

function pushAudioOption(
  options: AudioTrackOption[],
  codes: string[],
  track: EncoderTrack,
  index: number,
): void {
  if (track.kind === 'audio') {
    options.push({ id: track.id, label: `${codes[index]} · ${track.name}` });
  }
}

function hasOptionId(id: string, option: AudioTrackOption): boolean {
  return option.id === id;
}
