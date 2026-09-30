import { afterNextRender, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { effect, ElementRef, inject, Injector, input, untracked, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { ProjectLabels } from '@features/project/project.labels';
import { projectModule, templateKey } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { LookbookContextService } from '@services/lookbook-context.service';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { HifiContext } from '../storyboard.hifi.models';
import { StoryboardHifiService } from '../storyboard.hifi.service';
import { StoryboardChapter, StoryboardContext, StoryboardTab } from '../storyboard.models';
import { pendingScenes } from '../storyboard.rules';
import { StoryboardService } from '../storyboard.service';
import { StoryboardHifiView } from './hifi.component';
import { StoryboardPreviewDialog } from './preview.dialog';
import { StoryboardRail } from './rail.component';
import { sceneTitleId, StoryboardSceneCard } from './scene.component';

interface StoryboardTabDef {
  id: StoryboardTab;
  icon: string;
  labelKey: LanguageKey;
}

const STORYBOARD_TABS: StoryboardTabDef[] = [
  { id: 'sketch', icon: 'frames', labelKey: 'storyboard.tab.sketch' },
  { id: 'hifi', icon: 'image', labelKey: 'storyboard.tab.hifi' },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard',
  host: { 'data-testid': 'storyboard', class: 'contents' },
  imports: [
    Icon,
    CoreModule,
    StoryboardRail,
    StoryboardSceneCard,
    StoryboardHifiView,
    StoryboardPreviewDialog,
  ],
  templateUrl: './storyboard.component.html',
})
export class StoryboardModule {
  private readonly storyboards = inject(StoryboardService);
  private readonly hifi = inject(StoryboardHifiService);
  private readonly projects = inject(ProjectContextService);
  private readonly lookbooks = inject(LookbookContextService);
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
  readonly tabDefs = STORYBOARD_TABS;
  readonly tab = computed(this.buildTab.bind(this));
  readonly hifiCtx = computed(this.buildHifiContext.bind(this));

  constructor() {
    effect(this.ensureData.bind(this));
    effect(this.syncLookbook.bind(this));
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

  selectTab(tab: StoryboardTab): void {
    this.storyboards.selectTab(this.projectId(), tab);
    void this.storyboards.reloadLookbook(this.projectId());
  }

  tabCount(tab: StoryboardTab): string {
    const progress = this.ctx()?.progress;
    if (tab === 'sketch') {
      return String(progress?.frames ?? 0);
    }
    const hifi = this.hifiCtx()?.progress;
    return `${hifi?.done ?? 0}/${hifi?.total ?? progress?.frames ?? 0}`;
  }

  runHifi(): void {
    void this.hifi.runChapter(this.projectId());
  }

  pauseHifi(): void {
    this.hifi.togglePause(this.projectId());
  }

  stopHifi(): void {
    this.hifi.stop(this.projectId());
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
      this.storyboards.selectScene(this.projectId(), null);
    }
  }

  private buildContext(): StoryboardContext | null {
    return this.storyboards.contextOf(this.projectId());
  }

  private buildTab(): StoryboardTab {
    return this.storyboards.viewOf(this.projectId()).tab;
  }

  private buildHifiContext(): HifiContext | null {
    return this.hifi.contextOf(this.projectId());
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
      void this.hifi.ensureLoaded(projectId);
    });
  }

  private syncLookbook(): void {
    const projectId = this.projectId();
    if (this.lookbooks.revisionOf(projectId) > 0) {
      untracked(() => void this.storyboards.reloadLookbook(projectId));
    }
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
