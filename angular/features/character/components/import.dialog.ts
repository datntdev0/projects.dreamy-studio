import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { toggled } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { CharacterDialogsService } from '../character.dialogs.service';
import { KbCandidate, KbLookFact } from '../character.models';
import { CharacterService } from '../character.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character-import-dialog',
  host: { 'data-testid': 'character-import-dialog', class: 'contents' },
  imports: [Button, Icon, CoreModule],
  templateUrl: './import.dialog.html',
})
export class CharacterImportDialog {
  private readonly characters = inject(CharacterService);
  private readonly dialogs = inject(CharacterDialogsService);
  private readonly projects = inject(ProjectContextService);
  private readonly tabs = inject(TabsService);
  private readonly toasts = inject(ToastService);
  private readonly language = inject(LanguageService);

  readonly state = computed(this.buildState.bind(this));
  readonly candidates = computed(this.buildCandidates.bind(this));
  readonly picked = signal<string[]>([]);

  constructor() {
    effect(this.syncPicked.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  toggle(candidate: KbCandidate): void {
    this.picked.set(toggled(this.picked(), candidate.kbId));
  }

  isPicked(candidate: KbCandidate): boolean {
    return this.picked().includes(candidate.kbId);
  }

  predKey(look: KbLookFact): LanguageKey {
    return `novel.knowledge.pred.${look.pred}` as LanguageKey;
  }

  chaptersLabel(candidate: KbCandidate): string {
    const chapters = candidate.chapters;
    if (chapters.length === 0) {
      return this.language.translate('character.import.noChapter');
    }
    return this.language.translate('character.import.chapters', { list: chapters.join(', ') });
  }

  confirm(): void {
    const state = this.state();
    if (!state) {
      return;
    }
    const count = this.characters.importKb(state.projectId, this.picked());
    this.close();
    if (count > 0) {
      this.openModule(state.projectId);
      this.toasts.show(this.language.translate('character.import.done', { n: count }));
    }
  }

  private openModule(projectId: number): void {
    const project = this.projects.projectById(projectId);
    if (project) {
      this.tabs.openModule(project.id, project.name, 'character');
    }
  }

  private buildState(): ReturnType<CharacterDialogsService['stateOf']> {
    return this.dialogs.stateOf('import');
  }

  private buildCandidates(): KbCandidate[] {
    const state = this.state();
    return state ? (this.characters.contextOf(state.projectId)?.candidates ?? []) : [];
  }

  private syncPicked(): void {
    const state = this.state();
    untracked(this.resetPicked.bind(this, state !== null));
  }

  private resetPicked(open: boolean): void {
    this.picked.set(open ? this.candidates().map((candidate) => candidate.kbId) : []);
  }
}
