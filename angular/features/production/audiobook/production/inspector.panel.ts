import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { MixField } from '@services/models/audiobook.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue, setFieldValue } from '@shared/utils/dom';

import { MIX_FIELDS } from '../audiobook.editor.rules';
import { AudiobookContext, ChapterPanel } from '../audiobook.models';
import { clampMix } from '../audiobook.rules';
import { AudiobookService } from '../audiobook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-inspector-panel',
  host: { 'data-testid': 'audiobook-production-inspector-panel', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './inspector.panel.html',
})
export class AudiobookProductionInspectorPanel {
  private readonly audiobook = inject(AudiobookService);

  readonly projectId = input.required<number>();
  readonly mixFields = MIX_FIELDS;
  readonly ctx = computed(this.buildContext.bind(this));
  readonly panel = computed(this.buildPanel.bind(this));
  readonly blockers = computed(this.buildBlockers.bind(this));

  changeMix(field: MixField, event: Event): void {
    const value = clampMix(field, parseFloat(fieldValue(event)));
    setFieldValue(event, String(value));
    this.audiobook.setMix(this.projectId(), field, value);
  }

  private buildContext(): AudiobookContext | null {
    return this.audiobook.contextOf(this.projectId());
  }

  private buildPanel(): ChapterPanel | null {
    return this.ctx()?.chapterPanel ?? null;
  }

  private buildBlockers(): string[] {
    const blockers = this.panel()?.blockers ?? [];
    return blockers.map((blocker) => this.audiobook.messageText(blocker.message));
  }
}
