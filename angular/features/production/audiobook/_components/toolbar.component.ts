import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { projectModule, templateKey } from '@features/project/project.rules';
import { AudiobookMode } from '@services/models/audiobook.models';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { AudiobookDialogsService } from '../audiobook.dialogs.service';
import { AudiobookContext } from '../audiobook.models';
import { AudiobookNavigation } from '../audiobook.navigation';
import { AudiobookService } from '../audiobook.service';

interface ViewOption {
  mode: AudiobookMode;
  icon: string;
  labelKey: 'audiobook.editor.view.prod' | 'common.voices';
}

const VIEWS: ViewOption[] = [
  { mode: 'prod', icon: 'mic', labelKey: 'audiobook.editor.view.prod' },
  { mode: 'voices', icon: 'voice', labelKey: 'common.voices' },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-toolbar',
  host: { 'data-testid': 'audiobook-toolbar', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './toolbar.component.html',
})
export class AudiobookToolbar {
  private readonly navigation = inject(AudiobookNavigation);
  private readonly audiobook = inject(AudiobookService);
  private readonly dialogs = inject(AudiobookDialogsService);
  private readonly projects = inject(ProjectContextService);

  readonly ctx = input.required<AudiobookContext>();
  readonly project = computed(this.findProject.bind(this));
  readonly templateKey = templateKey;
  readonly canGenerate = computed(this.buildCanGenerate.bind(this));
  readonly moduleLabel = projectModule('audiobook').labelKey;
  readonly views = VIEWS;

  back(): void {
    this.navigation.back(this.ctx().projectId);
  }

  setMode(mode: AudiobookMode): void {
    this.audiobook.setMode(this.ctx().projectId, mode);
  }

  generateAll(): void {
    this.dialogs.openGenerate(this.ctx().projectId);
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.ctx().projectId);
  }

  private buildCanGenerate(): boolean {
    const ctx = this.ctx();
    return ctx.view.mode === 'prod' && Boolean(ctx.unit?.blocks);
  }
}
