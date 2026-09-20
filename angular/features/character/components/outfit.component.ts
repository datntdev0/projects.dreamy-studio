import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue, setFieldValue } from '@shared/utils/dom';

import { CharacterDialogsService } from '../character.dialogs.service';
// prettier-ignore
import { Character, CharacterContext, CharacterOutfit, CharacterRenameResult, SheetRef, SheetVersion } from '../character.models';
// prettier-ignore
import { activeSheet, canRemoveOutfit, CHARACTER_VIEWS, sheetKey, styleDef } from '../character.rules';
import { CharacterService, outfitNameId } from '../character.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character-outfit',
  host: { 'data-testid': 'character-outfit', '(focusin)': 'select()', '(click)': 'select()' },
  imports: [Icon, CoreModule],
  templateUrl: './outfit.component.html',
})
export class CharacterOutfitSection {
  private readonly characters = inject(CharacterService);
  private readonly dialogs = inject(CharacterDialogsService);
  private readonly toasts = inject(ToastService);
  private readonly language = inject(LanguageService);

  readonly ctx = input.required<CharacterContext>();
  readonly character = input.required<Character>();
  readonly outfit = input.required<CharacterOutfit>();
  readonly ref = computed(this.buildRef.bind(this));
  readonly selected = computed(this.buildSelected.bind(this));
  readonly running = computed(this.buildRunning.bind(this));
  readonly removable = computed(this.buildRemovable.bind(this));
  readonly sheet = computed(this.buildSheet.bind(this));
  readonly thumb = computed(this.buildThumb.bind(this));
  readonly nameId = computed(this.buildNameId.bind(this));
  readonly baseText = computed(this.buildBaseText.bind(this));
  readonly views = CHARACTER_VIEWS;

  select(): void {
    this.characters.selectOutfit(this.ctx().projectId, this.outfit().id);
  }

  generate(): void {
    this.dialogs.openGenerate(this.ctx().projectId, [this.ref()]);
  }

  pickLibrary(): void {
    this.dialogs.openLibrary(this.ctx().projectId, this.ref());
  }

  async upload(): Promise<void> {
    const path = await this.characters.pickFile();
    if (path) {
      await this.characters.importSheet(this.ctx().projectId, this.ref(), { kind: 'file', path });
    }
  }

  preview(): void {
    this.dialogs.openPreview(this.ctx().projectId, this.ref());
  }

  removeVersion(): void {
    const sheet = this.sheet();
    if (sheet) {
      this.characters.removeVersion(this.ctx().projectId, this.ref(), sheet.no);
    }
  }

  remove(): void {
    this.characters.removeOutfit(this.ctx().projectId, this.ref());
  }

  rename(event: Event): void {
    const result = this.characters.renameOutfit(
      this.ctx().projectId,
      this.ref(),
      fieldValue(event),
    );
    this.rejectRename(event, result);
  }

  setDesc(event: Event): void {
    this.characters.setOutfitDesc(this.ctx().projectId, this.ref(), fieldValue(event));
  }

  setPrompt(event: Event): void {
    this.characters.setOutfitPrompt(this.ctx().projectId, this.ref(), fieldValue(event));
  }

  buildPrompt(): void {
    this.characters.buildPrompt(this.ctx().projectId, this.ref());
  }

  async copyPrompt(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.outfit().prompt);
      this.toasts.show(this.language.translate('character.prompt.copied'));
    } catch {
      this.toasts.show(this.language.translate('character.prompt.copyFailed'), 'warning');
    }
  }

  private rejectRename(event: Event, result: CharacterRenameResult): void {
    if (result === 'ok') {
      return;
    }
    setFieldValue(event, this.outfit().name);
    if (result === 'duplicate') {
      this.toasts.show(this.language.translate('character.outfit.duplicate'), 'warning');
    }
  }

  private buildRef(): SheetRef {
    return { characterId: this.character().id, outfitId: this.outfit().id };
  }

  private buildSelected(): boolean {
    return this.ctx().outfit?.id === this.outfit().id;
  }

  private buildBaseText(): string {
    return styleDef(this.ctx().book.style).baseOutfit;
  }

  private buildRunning(): boolean {
    return this.ctx().running.includes(sheetKey(this.ref()));
  }

  private buildRemovable(): boolean {
    return canRemoveOutfit(this.character(), this.outfit());
  }

  private buildSheet(): SheetVersion | null {
    return activeSheet(this.outfit());
  }

  private buildThumb(): string | null {
    const sheet = this.sheet();
    return sheet ? this.characters.sheetUrl(sheet) : null;
  }

  private buildNameId(): string {
    return outfitNameId(this.outfit().id);
  }
}
