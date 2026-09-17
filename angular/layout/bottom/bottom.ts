import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CanvasOutputs } from '@features/canvas/components/outputs.component';
import { NovelOmniscient } from '@features/novel/components/knowledge-omniscient.component';
import { PipelineList } from '@features/pipeline/components/list.component';
import { PipelineLog } from '@features/pipeline/components/log.component';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { BottomTabId } from '../layout.models';
import { LayoutService } from '../layout.service';
import { TabsService } from '../tabs.service';

interface BottomTab {
  id: BottomTabId;
  labelKey: LanguageKey;
}

const BOTTOM_TABS: BottomTab[] = [
  { id: 'pipelines', labelKey: 'main.bottom.tab.pipelines' },
  { id: 'output', labelKey: 'main.bottom.tab.output' },
  { id: 'omniscient', labelKey: 'main.bottom.tab.omniscient' },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-bottom',
  imports: [Button, Icon, CoreModule, CanvasOutputs, NovelOmniscient, PipelineLog, PipelineList],
  templateUrl: './bottom.html',
})
export class Bottom {
  readonly layout = inject(LayoutService);
  private readonly editorTabs = inject(TabsService);
  readonly tabs = BOTTOM_TABS;
  readonly canvasProjectId = computed(this.buildCanvasProjectId.bind(this));

  selectTab(id: BottomTabId): void {
    this.layout.bottomTab.set(id);
  }

  private buildCanvasProjectId(): number | null {
    const tab = this.editorTabs.active();
    return tab.moduleId === 'canvas' ? tab.projectId : null;
  }
}
