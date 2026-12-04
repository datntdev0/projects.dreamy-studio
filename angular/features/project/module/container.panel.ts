import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Audiobook } from '@features/audiobook/components/audiobook.component';
import { Canvas } from '@features/canvas/components/canvas.component';
import { CharacterModule } from '@features/character/components/character.component';
import { Scripting } from '@features/scripting/components/scripting.component';
import { StoryboardModule } from '@features/storyboard/components/storyboard.component';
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
    Audiobook,
    Canvas,
    StoryboardModule,
  ],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'project-module-panel' },
})
export class ProjectModulePanel {
  readonly projectId = input.required<number>();
  readonly moduleId = input.required<ProjectModuleId>();
}
