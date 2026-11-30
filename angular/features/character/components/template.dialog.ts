// prettier-ignore
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';

import { CharacterDialogsService } from '../character.dialogs.service';
// prettier-ignore
import { Character, CharacterBook, CharacterOutfit, CharacterStyleId, SheetRef } from '../character.models';
// prettier-ignore
import { findCharacter, promptOf, selectedOutfit } from '../character.rules';
import { CharacterService } from '../character.service';
import { CHARACTER_STYLES } from '../character.styles';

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
  readonly style = signal<CharacterStyleId>(CHARACTER_STYLES[0].id);
  readonly text = signal('');
  readonly state = computed(this.buildState.bind(this));
  readonly book = computed(this.buildBook.bind(this));
  readonly character = computed(this.buildCharacter.bind(this));
  readonly outfit = computed(this.buildOutfit.bind(this));
  readonly styles = CHARACTER_STYLES;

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

  pickStyle(event: Event): void {
    this.style.set(fieldValue(event) as CharacterStyleId);
    this.resetText();
  }

  edit(event: Event): void {
    this.text.set(fieldValue(event));
  }

  generate(): void {
    const character = this.character();
    const outfit = this.outfit();
    if (character && outfit) {
      this.text.set(promptOf(character, outfit, this.style()));
    }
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
      this.toasts.show(this.language.translate('character.prompt.copied'));
    } catch {
      this.toasts.show(this.language.translate('character.prompt.copyFailed'), 'warning');
    }
  }

  outfitLabel(outfit: CharacterOutfit): string {
    return outfit.base ? this.language.translate('character.base.title') : outfit.name;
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
    this.style.set(this.book()?.style ?? CHARACTER_STYLES[0].id);
    this.resetText();
  }
}
