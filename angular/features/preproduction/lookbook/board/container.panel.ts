import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { ProjectLabels } from '@features/project/project.labels';
import { projectModule, templateKey } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { LookbookImagePipe } from '../_components/image.pipe';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookGenerationService } from '../lookbook.generation.service';
import { LookbookContext, LookbookEntry, LookbookKind } from '../lookbook.models';
import { coverOf } from '../lookbook.rules';
import { LookbookService } from '../lookbook.service';
import { LookbookBoardRail } from './rail.component';
import { LookbookBoardVariant } from './variant.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-board-panel',
  host: { 'data-testid': 'lookbook-board-panel', class: 'contents' },
  imports: [Icon, CoreModule, LookbookBoardRail, LookbookBoardVariant, LookbookImagePipe],
  templateUrl: './container.panel.html',
})
export class LookbookBoardPanel {
  private readonly lookbook = inject(LookbookService);
  private readonly dialogs = inject(LookbookDialogsService);
  private readonly generation = inject(LookbookGenerationService);
  private readonly projects = inject(ProjectContextService);
  private readonly projectLabels = inject(ProjectLabels);
  private readonly tabs = inject(TabsService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly project = computed(this.findProject.bind(this));
  readonly templateKey = templateKey;
  readonly missing = computed(this.buildMissing.bind(this));
  readonly batching = computed(this.buildBatching.bind(this));
  readonly moduleLabel = projectModule('lookbook').labelKey;
  readonly coverOf = coverOf;

  constructor() {
    effect(this.ensureData.bind(this));
  }

  back(): void {
    const project = this.project();
    if (project) {
      this.projects.selectOnly(project.id);
      this.tabs.openProject(project.id, project.name, this.projectLabels.iconOf(project.template));
    }
  }

  generateMissing(): void {
    void this.generation.generateMissing(this.projectId());
  }

  selectKind(kind: LookbookKind): void {
    this.lookbook.selectKind(this.projectId(), kind);
  }

  addVariant(entry: LookbookEntry): void {
    this.lookbook.addVariant(this.projectId(), entry.id);
  }

  importFromKnowledge(): void {
    this.dialogs.openImport({ projectId: this.projectId(), kind: this.ctx().kind.id });
  }

  createManually(): void {
    this.lookbook.addEntry(this.projectId(), this.ctx().kind.id);
  }

  private buildContext(): LookbookContext {
    return this.lookbook.contextOf(this.projectId());
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.projectId());
  }

  private buildMissing(): number {
    const { done, total } = this.ctx().progress;
    return total - done;
  }

  private buildBatching(): boolean {
    return this.generation.isBatching(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => {
      void this.lookbook.ensureLoaded(projectId);
    });
  }
}
