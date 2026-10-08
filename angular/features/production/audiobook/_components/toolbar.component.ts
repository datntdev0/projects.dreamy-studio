import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { projectModule, templateKey } from '@features/project/project.rules';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { AudiobookLabels } from '../audiobook.labels';
import { AudiobookContext } from '../audiobook.models';
import { AudiobookNavigation } from '../audiobook.navigation';
import { AudiobookPlayerService } from '../audiobook.player.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-toolbar',
  host: { 'data-testid': 'audiobook-toolbar', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './toolbar.component.html',
})
export class AudiobookToolbar {
  protected readonly labels = inject(AudiobookLabels);
  private readonly navigation = inject(AudiobookNavigation);
  private readonly projects = inject(ProjectContextService);
  private readonly player = inject(AudiobookPlayerService);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);

  readonly ctx = input.required<AudiobookContext>();
  readonly project = computed(this.findProject.bind(this));
  readonly templateKey = templateKey;
  readonly moduleLabel = projectModule('audiobook').labelKey;
  readonly chapterActive = computed(this.buildChapterActive.bind(this));
  readonly playing = computed(this.buildPlaying.bind(this));

  back(): void {
    this.navigation.back(this.ctx().projectId);
  }

  togglePlayback(): void {
    if (this.chapterActive()) {
      this.player.toggle();
      return;
    }
    if (!this.player.playChapter(this.ctx().projectId)) {
      this.toasts.show(this.languageService.translate('audiobook.editor.toast.noAudio'), 'warning');
    }
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.ctx().projectId);
  }

  private buildChapterActive(): boolean {
    const state = this.player.state();
    const unitId = this.ctx().unit?.id;
    return state.queue.length > 1 && state.queue.every((item) => item.unitId === unitId);
  }

  private buildPlaying(): boolean {
    return this.chapterActive() && this.player.playing();
  }
}
