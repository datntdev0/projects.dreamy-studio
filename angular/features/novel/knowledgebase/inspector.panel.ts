import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { KnowledgeItem } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';

import { NovelKnowledgeService } from '../novel.knowledge.service';
import { NovelKnowledgeDetail } from './detail.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-knowledge-inspector',
  imports: [CoreModule, NovelKnowledgeDetail],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'novel-knowledge-inspector' },
})
export class NovelKnowledgeInspector {
  private readonly knowledge = inject(NovelKnowledgeService);

  readonly novelId = input.required<number>();
  readonly item = computed(this.buildItem.bind(this));

  private buildItem(): KnowledgeItem | null {
    const sel = this.knowledge.viewOf(this.novelId()).sel;
    return sel === null
      ? null
      : (this.knowledge.of(this.novelId()).items.find((item) => item.id === sel) ?? null);
  }
}
