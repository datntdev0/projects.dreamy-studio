import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { EncoderEditorPanel } from '@features/postproduction/videoeditor/editor/container.panel';
import { LookbookBoardPanel } from '@features/preproduction/lookbook/board/container.panel';
import { ScriptingEditorPanel } from '@features/preproduction/scripting/editor/container.panel';
import { AudiobookProductionPanel } from '@features/production/audiobook/production/container.panel';
import { AudiobookVoicesPanel } from '@features/production/audiobook/voices/container.panel';
import { Canvas } from '@features/production/canvas/components/canvas.component';
import { StorybookBookPanel } from '@features/production/storybook/book/container.panel';
import { StoryboardModule } from '@features/storyboard/components/storyboard.component';
import { ProjectModuleId } from '@services/models/project.models';
import { AudiobookContextService } from '@services/production-audiobook-context.service';

import { isModuleAvailable } from '../project.rules';
import { ProjectModuleFrame } from './frame.component';
import { ProjectModulePlaceholder } from './placeholder.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-project-module-panel',
  imports: [
    ProjectModuleFrame,
    ProjectModulePlaceholder,
    LookbookBoardPanel,
    ScriptingEditorPanel,
    AudiobookProductionPanel,
    AudiobookVoicesPanel,
    Canvas,
    StorybookBookPanel,
    StoryboardModule,
    EncoderEditorPanel,
  ],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'project-module-panel', class: 'contents' },
})
export class ProjectModulePanel {
  protected readonly audiobooks = inject(AudiobookContextService);

  readonly projectId = input.required<number>();
  readonly moduleId = input.required<ProjectModuleId>();
  readonly available = computed(this.buildAvailable.bind(this));

  private buildAvailable(): boolean {
    return isModuleAvailable(this.moduleId());
  }
}
