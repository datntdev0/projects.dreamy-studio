import { afterNextRender, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { effect, ElementRef, inject, Injector, input, untracked, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { ProjectLabels } from '@features/project/project.labels';
import { projectModule, templateKey } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { StoryboardChapter, StoryboardContext } from '../storyboard.models';
import { pendingScenes } from '../storyboard.rules';
import { StoryboardService } from '../storyboard.service';
import { StoryboardRail } from './rail.component';
import { sceneTitleId, StoryboardSceneCard } from './scene.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard',
  host: { 'data-testid': 'storyboard', class: 'contents' },
  imports: [Icon, CoreModule, StoryboardRail, StoryboardSceneCard],
  templateUrl: './storyboard.component.html',
})
export class StoryboardModule {
  private readonly storyboards = inject(StoryboardService);
  private readonly projects = inject(ProjectContextService);
  private readonly projectLabels = inject(ProjectLabels);
  private readonly tabs = inject(TabsService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly project = computed(this.findProject.bind(this));
  readonly templateKey = templateKey;
  readonly pending = computed(this.countPending.bind(this));
  readonly chapterId = computed(this.findChapterId.bind(this));
  readonly moduleLabel = projectModule('storyboard').labelKey;
  readonly loading = this.storyboards.loading;

  constructor() {
    effect(this.ensureData.bind(this));
    effect(this.resetScroll.bind(this));
    effect(this.watchFocus.bind(this));
  }

  back(): void {
    const project = this.project();
    if (project) {
      this.projects.selectOnly(project.id);
      this.tabs.openProject(project.id, project.name, this.projectLabels.iconOf(project.template));
    }
  }

  generate(): void {
    void this.storyboards.generateChapter(this.projectId());
  }

  stop(): void {
    this.storyboards.stop(this.projectId());
  }

  addScene(chapter: StoryboardChapter): void {
    this.storyboards.addScene(this.projectId(), chapter.id);
  }

  clearSelection(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.storyboards.selectFrame(this.projectId(), null);
    }
  }

  private buildContext(): StoryboardContext | null {
    return this.storyboards.contextOf(this.projectId());
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.projectId());
  }

  private findChapterId(): string | null {
    return this.ctx()?.chapter?.id ?? null;
  }

  private countPending(): number {
    const chapter = this.ctx()?.chapter;
    return chapter ? pendingScenes(chapter).length : 0;
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => {
      void this.projects.ensureLoaded();
      void this.storyboards.ensureLoaded(projectId);
    });
  }

  private resetScroll(): void {
    untracked(this.scrollToTop.bind(this, this.chapterId()));
  }

  private scrollToTop(chapterId: string | null): void {
    if (chapterId !== null) {
      this.scroller()?.nativeElement.scrollTo({ top: 0 });
    }
  }

  private watchFocus(): void {
    if (this.ctx() && this.storyboards.viewOf(this.projectId()).focus) {
      untracked(this.scheduleFocus.bind(this));
    }
  }

  private scheduleFocus(): void {
    const sceneId = this.storyboards.consumeFocus(this.projectId());
    if (sceneId) {
      afterNextRender(this.applyFocus.bind(this, sceneId), { injector: this.injector });
    }
  }

  private applyFocus(sceneId: string): void {
    const field = this.host.nativeElement.ownerDocument.getElementById(sceneTitleId(sceneId));
    if (field instanceof HTMLInputElement) {
      field.scrollIntoView({ block: 'center', behavior: 'smooth' });
      field.focus({ preventScroll: true });
    }
  }
}
