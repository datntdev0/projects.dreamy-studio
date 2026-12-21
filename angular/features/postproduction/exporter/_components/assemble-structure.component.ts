import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { SegmentOption, Segments } from '@components/segments';
import { ExporterEpisodeBasis, ExporterEpisodeMode } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { EPISODE_SIZE_LIMITS, episodeCode, spanKey } from '../exporter.episodes.rules';
import { ExporterPlanEpisode } from '../exporter.models';
import { shortTime } from '../exporter.rules';
import { ExporterNumberField } from './number-field.component';

const MODES: ExporterEpisodeMode[] = ['single', 'auto', 'manual'];
const BASES: ExporterEpisodeBasis[] = ['chapter', 'unit'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-assemble-structure',
  host: { 'data-testid': 'exporter-assemble-structure', class: 'contents' },
  imports: [Icon, CoreModule, ExporterNumberField, Picker, Segments],
  templateUrl: './assemble-structure.component.html',
})
export class ExporterAssembleStructure {
  private readonly language = inject(LanguageService);

  readonly basis = input.required<ExporterEpisodeBasis>();
  readonly focus = input.required<number>();
  readonly mode = input.required<ExporterEpisodeMode>();
  readonly plan = input.required<ExporterPlanEpisode[]>();
  readonly size = input.required<number>();
  readonly template = input.required<string>();
  readonly basisChange = output<ExporterEpisodeBasis>();
  readonly focusChange = output<number>();
  readonly modeChange = output<ExporterEpisodeMode>();
  readonly sizeChange = output<number>();
  readonly templateChange = output<string>();
  readonly basisOptions = computed(this.buildBasisOptions.bind(this));
  readonly modeOptions = computed(this.buildModeOptions.bind(this));
  readonly sizeUnit = computed(this.buildSizeUnit.bind(this));
  readonly code = episodeCode;
  readonly limits = EPISODE_SIZE_LIMITS;
  readonly shortTime = shortTime;
  readonly spanKey = spanKey;

  pickBasis(value: string): void {
    this.basisChange.emit(value as ExporterEpisodeBasis);
  }

  pickMode(value: string): void {
    this.modeChange.emit(value as ExporterEpisodeMode);
  }

  typeTemplate(event: Event): void {
    this.templateChange.emit(fieldValue(event));
  }

  private buildBasisOptions(): PickerOption[] {
    return BASES.map(this.basisOptionOf.bind(this));
  }

  private basisOptionOf(basis: ExporterEpisodeBasis): PickerOption {
    return { value: basis, label: this.language.translate(`exporter.episodes.basisBy.${basis}`) };
  }

  private buildModeOptions(): SegmentOption[] {
    return MODES.map(this.modeOptionOf.bind(this));
  }

  private modeOptionOf(mode: ExporterEpisodeMode): SegmentOption {
    return { value: mode, label: this.language.translate(`exporter.episodes.mode.${mode}`) };
  }

  private buildSizeUnit(): string {
    return this.language.translate(`exporter.episodes.sizeUnit.${this.basis()}`);
  }
}
