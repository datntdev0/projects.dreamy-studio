import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { TabsService } from '@layout/tabs.service';
import { displayName } from '@services/models/novel.models';
import { NovelContextService } from '@services/novel-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { ScriptContext } from '../scripting.models';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-banners',
  host: { 'data-testid': 'scripting-editor-banners', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './banners.component.html',
})
export class ScriptingEditorBanners {
  private readonly projects = inject(ProjectContextService);
  private readonly novels = inject(NovelContextService);
  private readonly tabs = inject(TabsService);

  readonly ctx = input.required<ScriptContext>();
  readonly showKb = computed(this.buildShowKb.bind(this));
  readonly missing = computed(this.buildMissing.bind(this));

  openKnowledge(): void {
    const novelId = this.projects.projectById(this.ctx().projectId)?.novelId ?? null;
    const novel = novelId === null ? undefined : this.novels.novelById(novelId);
    if (novel) {
      this.tabs.openNovelTool('knowledge', novel.id, displayName(novel));
    }
  }

  private buildShowKb(): boolean {
    const ctx = this.ctx();
    return ctx.config.ranges && !!ctx.unit && !ctx.unit.meta;
  }

  private buildMissing(): string {
    return this.ctx().kb.missing.join(', ');
  }
}
