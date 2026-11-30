import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { CharacterDialogsService } from '../character.dialogs.service';
import { CharacterOutfit, SheetTarget } from '../character.models';
import { activeSheet, findTarget, hasPrompt } from '../character.rules';
import { CharacterService } from '../character.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character-generate-dialog',
  host: { 'data-testid': 'character-generate-dialog' },
  imports: [Button, Icon, CoreModule],
  templateUrl: './generate.dialog.html',
})
export class CharacterGenerateDialog {
  private readonly characters = inject(CharacterService);
  private readonly dialogs = inject(CharacterDialogsService);
  private readonly toasts = inject(ToastService);
  private readonly language = inject(LanguageService);

  readonly state = computed(this.buildState.bind(this));
  readonly targets = computed(this.buildTargets.bind(this));
  readonly ready = computed(this.buildReady.bind(this));
  readonly hasPrompt = hasPrompt;

  hasSheet(outfit: CharacterOutfit): boolean {
    return activeSheet(outfit) !== null;
  }

  close(): void {
    this.dialogs.close();
  }

  async confirm(): Promise<void> {
    const state = this.state();
    const ready = this.ready();
    if (!state || ready.length === 0) {
      return;
    }
    this.close();
    const done = await this.characters.generate(state.projectId, ready);
    this.announce(done, ready.length);
  }

  private announce(done: number, total: number): void {
    if (done === total) {
      this.toasts.show(this.language.translate('character.generate.done', { n: done }));
      return;
    }
    this.toasts.show(
      this.language.translate('character.generate.failed', { n: total - done }),
      'danger',
    );
  }

  private buildState(): ReturnType<CharacterDialogsService['stateOf']> {
    return this.dialogs.stateOf('generate');
  }

  private buildTargets(): SheetTarget[] {
    const state = this.state();
    const book = state ? this.characters.bookOf(state.projectId) : null;
    if (!state || !book) {
      return [];
    }
    return state.refs.map((ref) => findTarget(book, ref)).filter((target) => target !== null);
  }

  private buildReady(): SheetTarget[] {
    return this.targets().filter((target) => hasPrompt(target.outfit));
  }
}
