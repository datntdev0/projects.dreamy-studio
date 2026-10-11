import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderClip, EncoderSpectrum } from '@services/models/encoder.models';
import { EncoderTrack } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldValue, setFieldValue } from '@shared/utils/dom';

import { trackCodes } from '../encoder.rules';
import { EncoderService } from '../encoder.service';
import { defaultSpectrum, EncoderSpectrumLimit } from '../encoder.spectrum';
import { EncoderSpectrumNumberField, patchSpectrum } from '../encoder.spectrum';
import { resetSpectrum, SPECTRUM_BAR_CONTROLS, SPECTRUM_LIMITS } from '../encoder.spectrum';

interface AudioTrackOption {
  id: string;
  label: string;
}

interface SpectrumPoint {
  x: EncoderSpectrumNumberField;
  y: EncoderSpectrumNumberField;
  labelKey: LanguageKey;
}

const POINTS: SpectrumPoint[] = [
  {
    x: 'startX',
    y: 'startY',
    labelKey: 'encoder.spectrum.startPoint',
  },
  {
    x: 'endX',
    y: 'endY',
    labelKey: 'encoder.spectrum.endPoint',
  },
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
  readonly barControls = SPECTRUM_BAR_CONTROLS;

  numberOf(field: EncoderSpectrumNumberField): number {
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

  setColor(event: Event): void {
    this.apply(event, 'barColor', { barColor: fieldValue(event) });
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
    field: EncoderSpectrumNumberField | 'barColor',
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
