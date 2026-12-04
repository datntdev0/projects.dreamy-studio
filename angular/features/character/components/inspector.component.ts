import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { SegmentOption, Segments } from '@components/segments';
import { ArtStyle } from '@features/artstyle/artstyle.models';
import { ArtStyleService } from '@features/artstyle/artstyle.service';
import { SettingsDialogsService } from '@features/settings/settings.dialogs.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue, setFieldValue } from '@shared/utils/dom';

import { CharacterContext, CharacterEngineId, CharacterRenameResult } from '../character.models';
import { CharacterRole, CharacterStyleId, SheetFile, SheetRef } from '../character.models';
import { SheetVersion } from '../character.models';
import { activeSheet, CHARACTER_ENGINES, CHARACTER_ROLES, readyCount } from '../character.rules';
import { CHARACTER_NAME_ID, CharacterService } from '../character.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character-inspector',
  host: { 'data-testid': 'character-inspector', class: 'contents' },
  imports: [DatePipe, Icon, Segments, CoreModule],
  templateUrl: './inspector.component.html',
})
export class CharacterInspector {
  private readonly characters = inject(CharacterService);
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly artStyles = inject(ArtStyleService);
  private readonly settingsDialog = inject(SettingsDialogsService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly roles = computed(this.buildRoles.bind(this));
  readonly ready = computed(this.buildReady.bind(this));
  readonly sheet = computed(this.buildSheet.bind(this));
  readonly versions = computed(this.buildVersions.bind(this));
  readonly promptChanged = computed(this.buildPromptChanged.bind(this));
  readonly engines = CHARACTER_ENGINES;
  readonly styles = computed(this.buildStyles.bind(this));
  readonly styleMissing = computed(this.buildStyleMissing.bind(this));
  readonly nameId = CHARACTER_NAME_ID;

  constructor() {
    effect(this.ensureData.bind(this));
  }

  setEngine(event: Event): void {
    this.characters.setEngine(this.projectId(), fieldValue(event) as CharacterEngineId);
  }

  setStyle(event: Event): void {
    this.characters.setStyle(this.projectId(), fieldValue(event) as CharacterStyleId);
  }

  manageStyles(): void {
    this.settingsDialog.openDialog('artStyles');
  }

  rename(event: Event): void {
    const character = this.ctx()?.character;
    if (!character) {
      return;
    }
    const result = this.characters.renameCharacter(
      this.projectId(),
      character.id,
      fieldValue(event),
    );
    this.rejectRename(event, result, character.name);
  }

  setLook(event: Event): void {
    const character = this.ctx()?.character;
    if (character) {
      this.characters.setLook(this.projectId(), character.id, fieldValue(event));
    }
  }

  setRole(role: string): void {
    const character = this.ctx()?.character;
    if (character) {
      this.characters.setRole(this.projectId(), character.id, role as CharacterRole);
    }
  }

  selectVersion(no: number): void {
    const ref = this.selectedRef();
    if (ref) {
      this.characters.selectVersion(this.projectId(), ref, no);
    }
  }

  remove(): void {
    const character = this.ctx()?.character;
    if (character) {
      this.characters.removeCharacter(this.projectId(), character.id);
    }
  }

  sourceKey(sheet: SheetFile): LanguageKey {
    if (sheet.source === 'uploaded') {
      return 'character.inspector.source.uploaded';
    }
    const engine = this.engines.find((item) => item.id === sheet.engine);
    return engine ? engine.labelKey : 'character.inspector.source.library';
  }

  private rejectRename(event: Event, result: CharacterRenameResult, name: string): void {
    if (result === 'ok') {
      return;
    }
    setFieldValue(event, name);
    if (result === 'duplicate') {
      this.toasts.show(this.language.translate('common.characterDuplicate'), 'warning');
    }
  }

  private selectedRef(): SheetRef | null {
    const ctx = this.ctx();
    return ctx?.character && ctx.outfit
      ? { characterId: ctx.character.id, outfitId: ctx.outfit.id }
      : null;
  }

  private buildStyles(): ArtStyle[] {
    return this.artStyles.sorted();
  }

  private buildStyleMissing(): boolean {
    const book = this.ctx()?.book;
    return !!book && !this.artStyles.loading() && !this.artStyles.find(book.style);
  }

  private buildContext(): CharacterContext | null {
    return this.characters.contextOf(this.projectId());
  }

  private buildRoles(): SegmentOption[] {
    return CHARACTER_ROLES.map((role) => ({
      value: role.id,
      label: this.language.translate(role.labelKey),
    }));
  }

  private buildReady(): number {
    const character = this.ctx()?.character;
    return character ? readyCount(character) : 0;
  }

  private buildSheet(): SheetVersion | null {
    const outfit = this.ctx()?.outfit;
    return outfit ? activeSheet(outfit) : null;
  }

  private buildVersions(): SheetVersion[] {
    return [...(this.ctx()?.outfit?.versions ?? [])].reverse();
  }

  private buildPromptChanged(): boolean {
    const ctx = this.ctx();
    const sheet = this.sheet();
    return (
      !!ctx?.outfit &&
      !!sheet &&
      sheet.source === 'generated' &&
      sheet.prompt !== ctx.outfit.prompt.trim()
    );
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => void this.characters.ensureLoaded(projectId));
    untracked(() => void this.artStyles.ensureLoaded());
  }
}
