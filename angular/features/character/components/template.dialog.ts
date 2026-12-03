import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { ArtStyle } from '@features/artstyle/artstyle.models';
import { DEFAULT_ART_STYLE_ID } from '@features/artstyle/artstyle.rules';
import { ArtStyleService } from '@features/artstyle/artstyle.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';

import { CharacterDialogsService } from '../character.dialogs.service';
import { Character, CharacterBook, CharacterOutfit, CharacterStyleId } from '../character.models';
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
  private readonly artStyles = inject(ArtStyleService);

  readonly characterId = signal<string | null>(null);
  readonly outfitId = signal<string | null>(null);
  readonly style = signal<CharacterStyleId>(DEFAULT_ART_STYLE_ID);
  readonly text = signal('');
  readonly generating = signal(false);
  readonly state = computed(this.buildState.bind(this));
  readonly book = computed(this.buildBook.bind(this));
  readonly character = computed(this.buildCharacter.bind(this));
  readonly outfit = computed(this.buildOutfit.bind(this));
  readonly styles = computed(this.buildStyles.bind(this));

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

  async generate(): Promise<void> {
    const state = this.state();
    const character = this.character();
    const outfit = this.outfit();
    if (!state || !character || !outfit || this.generating()) {
      return;
    }
    const ref = { characterId: character.id, outfitId: outfit.id };
    this.generating.set(true);
    try {
      const prompt = await this.characters.generatePrompt(state.projectId, ref, this.style());
      if (prompt !== null) {
        this.text.set(prompt);
      }
    } finally {
      this.generating.set(false);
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

  private buildStyles(): ArtStyle[] {
    return this.artStyles.sorted();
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
    this.style.set(this.book()?.style ?? DEFAULT_ART_STYLE_ID);
    this.resetText();
    void this.artStyles.ensureLoaded();
  }
}
