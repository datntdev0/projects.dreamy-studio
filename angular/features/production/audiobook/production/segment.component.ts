import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { BLOCK_TYPES } from '@features/preproduction/scripting/scripting.rules';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { segmentActions, STATE_ICONS, stateKey } from '../audiobook.editor.rules';
import { AudiobookLabels } from '../audiobook.labels';
import {
  SegmentAction,
  SegmentActionKind,
  SegmentRow,
  SegmentStateIcon,
} from '../audiobook.models';
import { StaleReason } from '../audiobook.models';
import { AudiobookNavigation } from '../audiobook.navigation';
import { AudiobookPlayerService } from '../audiobook.player.service';
import { AudiobookService } from '../audiobook.service';

interface SegmentWarning {
  kind: SegmentWarningKind;
  text: string;
}

type SegmentWarningKind = StaleReason | 'noVoice';

const NO_DURATION = '—';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-segment',
  host: { 'data-testid': 'audiobook-production-segment', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './segment.component.html',
})
export class AudiobookProductionSegment {
  protected readonly labels = inject(AudiobookLabels);
  protected readonly player = inject(AudiobookPlayerService);
  private readonly audiobook = inject(AudiobookService);
  private readonly navigation = inject(AudiobookNavigation);
  private readonly languageService = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly row = input.required<SegmentRow>();
  readonly definition = computed(this.buildDefinition.bind(this));
  readonly stateLabel = computed(this.buildStateLabel.bind(this));
  readonly stateIcon = computed(this.buildStateIcon.bind(this));
  readonly playing = computed(this.buildPlaying.bind(this));
  readonly progress = computed(this.buildProgress.bind(this));
  readonly duration = computed(this.buildDuration.bind(this));
  readonly warnings = computed(this.buildWarnings.bind(this));
  readonly actions = computed(this.buildActions.bind(this));

  play(): void {
    this.player.playSegment(this.projectId(), this.row().block.id);
  }

  run(kind: SegmentActionKind): void {
    const blockId = this.row().block.id;
    const projectId = this.projectId();
    if (kind === 'regen') {
      this.audiobook.regenerate(projectId, blockId);
    } else {
      this.navigation.editBlock(projectId, blockId);
    }
  }

  private buildDefinition(): (typeof BLOCK_TYPES)[keyof typeof BLOCK_TYPES] {
    return BLOCK_TYPES[this.row().block.type];
  }

  private buildStateLabel(): string {
    return this.languageService.translate(stateKey(this.row().state));
  }

  private buildStateIcon(): SegmentStateIcon {
    return STATE_ICONS[this.row().state];
  }

  private buildPlaying(): boolean {
    return this.player.isCurrentSegment(this.row().block.id);
  }

  private buildDuration(): string {
    const record = this.row().record;
    return record ? this.labels.duration(record.dur) : NO_DURATION;
  }

  private buildWarnings(): SegmentWarning[] {
    const warnings = this.row().reasons.map(this.reasonWarning.bind(this));
    return this.row().voice ? warnings : [this.noVoiceWarning(), ...warnings];
  }

  private reasonWarning(reason: StaleReason): SegmentWarning {
    return { kind: reason, text: this.audiobook.reasonText(reason) };
  }

  private noVoiceWarning(): SegmentWarning {
    return {
      kind: 'noVoice',
      text: this.languageService.translate('audiobook.editor.seg.noVoice'),
    };
  }

  private buildActions(): SegmentAction[] {
    return segmentActions(this.row());
  }

  private buildProgress(): string | null {
    return this.playing() ? `${this.player.itemPercent()}%` : null;
  }
}
