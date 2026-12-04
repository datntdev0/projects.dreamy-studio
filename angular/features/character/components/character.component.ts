import { afterNextRender, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { effect, ElementRef, inject, Injector, input, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { ProjectLabels } from '@features/project/project.labels';
import { projectModule } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { CharacterDialogsService } from '../character.dialogs.service';
import { CharacterContext, SheetTarget } from '../character.models';
import { hasPrompt } from '../character.rules';
import { CharacterService } from '../character.service';
import { CharacterOutfitSection } from './outfit.component';
import { CharacterRail } from './rail.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character',
  host: { 'data-testid': 'character', class: 'contents' },
  imports: [Icon, CoreModule, CharacterRail, CharacterOutfitSection],
  templateUrl: './character.component.html',
})
export class CharacterModule {
  private readonly characters = inject(CharacterService);
  private readonly dialogs = inject(CharacterDialogsService);
  private readonly projects = inject(ProjectContextService);
  private readonly projectLabels = inject(ProjectLabels);
  private readonly tabs = inject(TabsService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly project = computed(this.findProject.bind(this));
  readonly ready = computed(this.buildReady.bind(this));
  readonly moduleLabel = projectModule('character').labelKey;

  constructor() {
    effect(this.ensureData.bind(this));
    effect(this.watchFocus.bind(this));
  }

  back(): void {
    const project = this.project();
    if (project) {
      this.projects.selectOnly(project.id);
      this.tabs.openProject(project.id, project.name, this.projectLabels.iconOf(project.template));
    }
  }

  generateMissing(): void {
    this.dialogs.openGenerate(this.projectId(), this.ready());
  }

  stop(): void {
    void this.characters.cancel(this.projectId());
  }

  addCharacter(): void {
    this.characters.addCharacter(this.projectId());
  }

  addOutfit(c: CharacterContext): void {
    if (c.character) {
      this.characters.addOutfit(c.projectId, c.character.id);
    }
  }

  importKb(): void {
    this.dialogs.openImport(this.projectId());
  }

  private buildContext(): CharacterContext | null {
    return this.characters.contextOf(this.projectId());
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.projectId());
  }

  private buildReady(): SheetTarget[] {
    return (this.ctx()?.missing ?? []).filter((target) => hasPrompt(target.outfit));
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => {
      void this.projects.ensureLoaded();
      void this.characters.ensureLoaded(projectId);
    });
  }

  private watchFocus(): void {
    if (this.ctx()?.view.focus) {
      untracked(this.scheduleFocus.bind(this));
    }
  }

  private scheduleFocus(): void {
    const id = this.characters.consumeFocus(this.projectId());
    if (id) {
      afterNextRender(this.applyFocus.bind(this, id), { injector: this.injector });
    }
  }

  private applyFocus(id: string): void {
    const field = this.host.nativeElement.ownerDocument.getElementById(id);
    if (field instanceof HTMLInputElement) {
      field.scrollIntoView({ block: 'nearest' });
      field.focus({ preventScroll: true });
      field.select();
    }
  }
}
