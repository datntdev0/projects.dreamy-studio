import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { NovelOmniscient } from '@features/novel/knowledgebase/omniscient.component';
import { PipelineListPanel } from '@features/pipeline/list/container.panel';
import { PipelineLogPanel } from '@features/pipeline/log/container.panel';
import { ExporterEditorRendersPanel } from '@features/postproduction/exporter/editor/renders.panel';
import { CanvasOutputs } from '@features/production/canvas/components/outputs.component';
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
  { id: 'pipelines', labelKey: 'common.pipelines' },
  { id: 'output', labelKey: 'main.bottom.tab.output' },
  { id: 'omniscient', labelKey: 'common.omniscient' },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-bottom',
  host: { class: 'contents' },
  imports: [
    Button,
    Icon,
    CoreModule,
    CanvasOutputs,
    ExporterEditorRendersPanel,
    NovelOmniscient,
    PipelineLogPanel,
    PipelineListPanel,
  ],
  templateUrl: './bottom.html',
})
export class Bottom {
  readonly layout = inject(LayoutService);
  private readonly editorTabs = inject(TabsService);
  readonly tabs = BOTTOM_TABS;
  readonly canvasProjectId = computed(this.buildCanvasProjectId.bind(this));
  readonly exporterProjectId = computed(this.buildExporterProjectId.bind(this));

  selectTab(id: BottomTabId): void {
    this.layout.bottomTab.set(id);
  }

  private buildCanvasProjectId(): number | null {
    const tab = this.editorTabs.active();
    return tab.moduleId === 'canvas' ? tab.projectId : null;
  }

  private buildExporterProjectId(): number | null {
    const tab = this.editorTabs.active();
    return tab.moduleId === 'exporter' ? tab.projectId : null;
  }
}
