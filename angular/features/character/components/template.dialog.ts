import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';

import { CharacterDialogsService } from '../character.dialogs.service';
import { Character, CharacterBook, CharacterOutfit } from '../character.models';
import { SheetRef } from '../character.models';
import { findCharacter, selectedOutfit } from '../character.rules';
import { CharacterService } from '../character.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character-template-dialog',
  host: { 'data-testid': 'character-template-dialog' },
  imports: [Button, Icon, CoreModule],
  templateUrl: './template.dialog.html',
})
export class CharacterTemplateDialog {
  private readonly characters = inject(CharacterService);
  private readonly dialogs = inject(CharacterDialogsService);
  private readonly toasts = inject(ToastService);
  private readonly language = inject(LanguageService);

  readonly characterId = signal<string | null>(null);
  readonly outfitId = signal<string | null>(null);
  readonly text = signal('');
  readonly state = computed(this.buildState.bind(this));
  readonly book = computed(this.buildBook.bind(this));
  readonly character = computed(this.buildCharacter.bind(this));
  readonly outfit = computed(this.buildOutfit.bind(this));

  constructor() {
    effect(this.syncOpen.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  pickCharacter(event: Event): void {
    this.characterId.set(fieldValue(event));
    this.outfitId.set(null);
    this.resetText();
  }

  pickOutfit(event: Event): void {
    this.outfitId.set(fieldValue(event));
    this.resetText();
  }

  edit(event: Event): void {
    this.text.set(fieldValue(event));
  }

  apply(): void {
    const state = this.state();
    const character = this.character();
    const outfit = this.outfit();
    if (state && character && outfit && this.text().trim()) {
      const ref = { characterId: character.id, outfitId: outfit.id };
      this.characters.setOutfitPrompt(state.projectId, ref, this.text().trim());
      this.toasts.show(this.language.translate('character.template.applied'));
    }
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.text());
      this.toasts.show(this.language.translate('common.promptCopied'));
    } catch {
      this.toasts.show(this.language.translate('character.prompt.copyFailed'), 'warning');
    }
  }

  outfitLabel(outfit: CharacterOutfit): string {
    return outfit.base ? this.language.translate('common.characterSheet') : outfit.name;
  }

  private resetText(): void {
    this.text.set('');
  }

  private buildState(): ReturnType<CharacterDialogsService['stateOf']> {
    return this.dialogs.stateOf('template');
  }

  private buildBook(): CharacterBook | null {
    const state = this.state();
    return state ? this.characters.bookOf(state.projectId) : null;
  }

  private buildCharacter(): Character | null {
    const book = this.book();
    return book ? (findCharacter(book, this.characterId()) ?? book.characters[0] ?? null) : null;
  }

  private buildOutfit(): CharacterOutfit | null {
    return selectedOutfit(this.character(), this.outfitId());
  }

  private syncOpen(): void {
    const state = this.state();
    if (state) {
      untracked(this.prepare.bind(this, state.refs[0] ?? null));
    }
  }

  private prepare(ref: SheetRef | null): void {
    this.characterId.set(ref?.characterId ?? null);
    this.outfitId.set(ref?.outfitId ?? null);
    this.resetText();
  }
}
