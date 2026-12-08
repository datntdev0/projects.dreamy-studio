import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';

import { CanvasActions } from './canvas.actions';
import { CanvasSurface } from './canvas.surface';

interface StatusView {
  running: boolean;
  key: LanguageKey;
  params: LanguageParams | undefined;
}

const PERCENT = 100;
const IDLE_STATUS: StatusView = { running: false, key: 'canvas.status.idle', params: undefined };

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-toolbar',
  host: { class: 'nv-bar-r', 'data-testid': 'cv-toolbar' },
  imports: [Icon, CoreModule],
  templateUrl: './toolbar.component.html',
})
export class CanvasToolbar {
  protected readonly surface = inject(CanvasSurface);
  protected readonly actions = inject(CanvasActions);

  readonly unsaved = computed(this.buildUnsaved.bind(this));
  readonly status = computed(this.buildStatus.bind(this));

  private buildUnsaved(): boolean {
    return this.surface.state()?.unsaved ?? false;
  }

  private buildStatus(): StatusView {
    const run = this.surface.state()?.run;
    const node = run && this.surface.nodeById(run.order[run.index] ?? '');
    if (!run || !node) {
      return IDLE_STATUS;
    }
    const total = run.order.length;
    const params = { title: node.title, index: Math.min(run.index + 1, total), total };
    if (node.status === 'running') {
      const pct = Math.round(node.progress * PERCENT);
      return { running: true, key: 'canvas.status.runningPct', params: { ...params, pct } };
    }
    return { running: true, key: 'canvas.status.running', params };
  }
}
