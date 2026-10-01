import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderRender } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';
import { formatBytes, formatStamp } from '@shared/utils/format';

import { EncoderDialogsService } from '../encoder.dialogs.service';
import { encoderBadge, presetById, statusKey, statusTone } from '../encoder.export';
import { shortTime } from '../encoder.rules';
import { EncoderService } from '../encoder.service';

const PERCENT = 100;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-renders-panel',
  host: { 'data-testid': 'encoder-editor-renders-panel' },
  imports: [Icon, CoreModule],
  templateUrl: './renders.panel.html',
})
export class EncoderEditorRendersPanel {
  private readonly encoder = inject(EncoderService);
  private readonly dialogs = inject(EncoderDialogsService);

  readonly projectId = input.required<number>();
  readonly renders = computed(this.buildRenders.bind(this));
  readonly statusKey = statusKey;
  readonly statusTone = statusTone;
  readonly encoderBadge = encoderBadge;
  readonly formatBytes = formatBytes;
  readonly formatStamp = formatStamp;
  readonly shortTime = shortTime;

  percent(render: EncoderRender): number {
    return Math.round(render.progress * PERCENT);
  }

  iconOf(render: EncoderRender): string {
    return presetById(render.presetId).icon;
  }

  isActive(render: EncoderRender): boolean {
    return render.status === 'running' || render.status === 'queued';
  }

  cancel(render: EncoderRender): void {
    void this.encoder.cancelRender(this.projectId(), render.id);
  }

  isDone(render: EncoderRender): boolean {
    return render.status === 'done';
  }

  open(render: EncoderRender, reveal: boolean): void {
    void this.encoder.openRender(this.projectId(), render.id, reveal);
  }

  openExport(): void {
    this.dialogs.openExport(this.projectId());
  }

  private buildRenders(): EncoderRender[] {
    return this.encoder.rendersOf(this.projectId());
  }
}
