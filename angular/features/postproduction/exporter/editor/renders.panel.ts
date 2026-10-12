import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { ExporterRender } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { formatBytes, formatStamp } from '@shared/utils/format';

import { ExporterDialogsService } from '../exporter.dialogs.service';
import { shortTime } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { encoderBadge, renderIcon, statusKey, statusTone } from '../exporter.settings';

const PERCENT = 100;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-renders-panel',
  host: { 'data-testid': 'exporter-editor-renders-panel' },
  imports: [Icon, CoreModule],
  templateUrl: './renders.panel.html',
})
export class ExporterEditorRendersPanel {
  private readonly exporter = inject(ExporterService);
  private readonly dialogs = inject(ExporterDialogsService);

  readonly projectId = input.required<number>();
  readonly renders = computed(this.buildRenders.bind(this));
  readonly statusKey = statusKey;
  readonly statusTone = statusTone;
  readonly encoderBadge = encoderBadge;
  readonly formatBytes = formatBytes;
  readonly formatStamp = formatStamp;
  readonly shortTime = shortTime;

  percent(render: ExporterRender): number {
    return Math.round(render.progress * PERCENT);
  }

  iconOf(render: ExporterRender): string {
    return renderIcon(render.presetId);
  }

  isActive(render: ExporterRender): boolean {
    return render.status === 'running' || render.status === 'queued';
  }

  cancel(render: ExporterRender): void {
    void this.exporter.cancelRender(this.projectId(), render.id);
  }

  hasOutput(render: ExporterRender): boolean {
    return render.status === 'done' && render.path !== null;
  }

  open(render: ExporterRender, reveal: boolean): void {
    void this.exporter.openRender(this.projectId(), render.id, reveal);
  }

  openExport(): void {
    this.dialogs.openExport(this.projectId());
  }

  private buildRenders(): ExporterRender[] {
    return this.exporter.rendersOf(this.projectId());
  }
}
