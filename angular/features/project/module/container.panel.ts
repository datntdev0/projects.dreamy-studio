import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Canvas } from '@features/canvas/components/canvas.component';
import { CharacterModule } from '@features/character/components/character.component';
import { AudiobookProductionPanel } from '@features/production/audiobook/production/container.panel';
import { AudiobookVoicesPanel } from '@features/production/audiobook/voices/container.panel';
import { Scripting } from '@features/scripting/components/scripting.component';
import { StoryboardModule } from '@features/storyboard/components/storyboard.component';
import { AudiobookContextService } from '@services/audiobook-context.service';
import { ProjectModuleId } from '@services/models/project.models';

import { ProjectModuleFrame } from './frame.component';
import { ProjectModulePlaceholder } from './placeholder.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-project-module-panel',
  imports: [
    ProjectModuleFrame,
    ProjectModulePlaceholder,
    CharacterModule,
    Scripting,
    AudiobookProductionPanel,
    AudiobookVoicesPanel,
    Canvas,
    StoryboardModule,
  ],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'project-module-panel' },
})
export class ProjectModulePanel {
  protected readonly audiobooks = inject(AudiobookContextService);

  readonly projectId = input.required<number>();
  readonly moduleId = input.required<ProjectModuleId>();
}
