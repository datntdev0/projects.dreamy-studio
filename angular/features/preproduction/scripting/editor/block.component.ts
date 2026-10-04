import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { LayoutService } from '@layout/layout.service';
import { BlockType, CastMember, ScriptBlock } from '@services/models/scripting.models';
import { findBlock, speakerClass } from '@services/models/scripting.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { arrowTarget, placeCaret, textFieldsIn } from '../scripting.caret';
import { ScriptingLabels } from '../scripting.labels';
import { MENU_DIVIDER, menuItem, ScriptingMenuRow } from '../scripting.menu.service';
import { ScriptingMenuService } from '../scripting.menu.service';
import { BlockPatch, BlockTypeDef, ChoiceDef } from '../scripting.models';
import { MoveDirection, ScriptContext } from '../scripting.models';
import { BLOCK_TYPES, DIALOGUE_EXTS, hasSpeaker, isScreenplay } from '../scripting.rules';
import { SCENE_TIMES, SHOT_SIZES } from '../scripting.rules';
import { speakerOf } from '../scripting.rules';
import { ScriptingService } from '../scripting.service';
import { ScriptingEditorText } from './text.directive';

const SCROLL_SELECTOR = '[data-testid="sc-scroll"]';

const PLACEHOLDER_KEYS: Partial<Record<BlockType, LanguageKey>> = {
  dialogue: 'scripting.editor.block.dialogue',
  shot: 'scripting.editor.block.shot.subject',
  sfx: 'scripting.editor.block.sfx.placeholder',
};

type ChoiceField = 'time' | 'shot';

function timeOption(time: string): PickerOption {
  return { value: time, label: time };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-block',
  host: { 'data-testid': 'scripting-editor-block', class: 'contents' },
  imports: [Icon, Picker, CoreModule, NgTemplateOutlet, ScriptingEditorText],
  templateUrl: './block.component.html',
})
export class ScriptingEditorBlock {
  protected readonly labels = inject(ScriptingLabels);
  private readonly scripting = inject(ScriptingService);
  private readonly menus = inject(ScriptingMenuService);
  private readonly layout = inject(LayoutService);
  private readonly languageService = inject(LanguageService);

  readonly ctx = input.required<ScriptContext>();
  readonly block = input.required<ScriptBlock>();
  readonly no = input.required<number>();
  readonly shotOptions = computed(this.buildShotOptions.bind(this));
  readonly timeOptions = computed(this.buildTimeOptions.bind(this));
  readonly definition = computed(this.buildDefinition.bind(this));
  readonly typeLabel = computed(this.buildTypeLabel.bind(this));
  readonly speaker = computed(this.buildSpeaker.bind(this));
  readonly speakerClass = computed(this.buildSpeakerClass.bind(this));
  readonly selected = computed(this.buildSelected.bind(this));
  readonly hasLine = computed(this.buildHasLine.bind(this));
  readonly blockClass = computed(this.buildBlockClass.bind(this));
  readonly placeholderKey = computed(this.buildPlaceholderKey.bind(this));
  readonly seconds = computed(this.buildSeconds.bind(this));

  select(): void {
    const ctx = this.ctx();
    if (ctx.view.sel !== this.block().id) {
      this.scripting.selectBlock(ctx.projectId, this.block().id);
    }
  }

  editText(text: string): void {
    this.patch({ text });
  }

  editParen(event: Event): void {
    this.patch({ paren: (event.target as HTMLInputElement).value });
  }

  editLocation(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = input.value.toUpperCase();
    this.patch({ loc: input.value });
  }

  editChoice(field: ChoiceField, value: string): void {
    this.patch({ [field]: value });
  }

  editSeconds(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.patch({ seconds: parseFloat(input.value || '0') });
    const fresh = findBlock(this.scripting.contextOf(this.ctx().projectId)?.unit, this.block().id);
    input.value = ((fresh?.ms ?? 0) / 1000).toFixed(1);
  }

  openTypeMenu(event: Event): void {
    this.menus.open(event.currentTarget as HTMLElement, this.typeRows());
  }

  openWhoMenu(event: Event): void {
    this.menus.open(event.currentTarget as HTMLElement, this.whoRows());
  }

  setType(type: BlockType): void {
    this.scripting.setBlockType(this.ctx().projectId, this.block().id, type);
  }

  setWho(who: string): void {
    this.patch({ who });
  }

  setExt(ext: string): void {
    this.patch({ ext });
  }

  manageCast(): void {
    this.layout.selectRightTab('inspector');
    this.layout.inspectorOpen.set(true);
  }

  move(direction: MoveDirection): void {
    this.scripting.moveBlock(this.ctx().projectId, this.block().id, direction);
  }

  openBlockMenu(event: Event): void {
    this.select();
    this.menus.open(event.currentTarget as HTMLElement, this.blockRows());
  }

  insertAbove(): void {
    this.scripting.insertBefore(this.ctx().projectId, this.block().id);
  }

  insertBelow(): void {
    this.scripting.insertAfter(this.ctx().projectId, this.block().id);
  }

  remove(): void {
    this.scripting.removeBlock(this.ctx().projectId, this.block().id);
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.isComposing) {
      return;
    }
    const element = event.currentTarget as HTMLElement;
    const key = event.key;
    if (key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.scripting.insertAfter(this.ctx().projectId, this.block().id);
    } else if (key === 'Backspace' && !element.textContent) {
      event.preventDefault();
      this.remove();
    } else if (key === 'Tab') {
      event.preventDefault();
      this.scripting.cycleBlockType(this.ctx().projectId, this.block().id, event.shiftKey);
    } else if ((key === 'ArrowUp' || key === 'ArrowDown') && !event.shiftKey) {
      this.moveCaret(event, element);
    }
  }

  private moveCaret(event: KeyboardEvent, element: HTMLElement): void {
    const fields = textFieldsIn(element.closest(SCROLL_SELECTOR));
    const target = arrowTarget(event.key, element, fields);
    if (target) {
      event.preventDefault();
      placeCaret(target);
    }
  }

  private patch(patch: BlockPatch): void {
    this.scripting.patchBlock(this.ctx().projectId, this.block().id, patch);
  }

  private blockRows(): ScriptingMenuRow[] {
    const blocks = this.ctx().unit?.blocks ?? [];
    const index = blocks.findIndex(this.isOwnBlock.bind(this));
    const last = blocks.length - 1;
    return [
      this.menuRow(
        'scripting.editor.block.insertAbove',
        'plus',
        false,
        this.insertAbove.bind(this),
      ),
      this.menuRow(
        'scripting.editor.block.insertBelow',
        'plus',
        false,
        this.insertBelow.bind(this),
      ),
      this.menuRow('scripting.editor.block.up', 'arrow-up', index <= 0, this.move.bind(this, 'up')),
      this.menuRow(
        'scripting.editor.block.down',
        'arrow-down',
        index >= last,
        this.move.bind(this, 'down'),
      ),
      MENU_DIVIDER,
      this.menuRow('common.delete', 'trash', false, this.remove.bind(this)),
    ];
  }

  private menuRow(
    key: LanguageKey,
    icon: string,
    disabled: boolean,
    run: () => void,
  ): ScriptingMenuRow {
    return menuItem(this.languageService.translate(key), icon, disabled, run);
  }

  private isOwnBlock(candidate: ScriptBlock): boolean {
    return candidate.id === this.block().id;
  }

  private typeRows(): ScriptingMenuRow[] {
    return this.ctx().config.types.map(this.typeRow.bind(this));
  }

  private typeRow(type: BlockType): ScriptingMenuRow {
    const definition = BLOCK_TYPES[type];
    return menuItem(
      this.languageService.translate(definition.labelKey),
      definition.icon,
      type === this.block().type,
      this.setType.bind(this, type),
    );
  }

  private whoRows(): ScriptingMenuRow[] {
    return [
      ...this.ctx().cast.map(this.whoRow.bind(this)),
      MENU_DIVIDER,
      ...this.extRows(),
      menuItem(
        this.languageService.translate('scripting.editor.block.manage'),
        'settings',
        false,
        this.manageCast.bind(this),
      ),
    ];
  }

  private whoRow(member: CastMember): ScriptingMenuRow {
    return menuItem(
      this.labels.speakerName(member),
      'user',
      member.id === this.block().who,
      this.setWho.bind(this, member.id),
    );
  }

  private extRows(): ScriptingMenuRow[] {
    if (!isScreenplay(this.ctx().config)) {
      return [];
    }
    return [...DIALOGUE_EXTS.map(this.extRow.bind(this)), MENU_DIVIDER];
  }

  private extRow(ext: ChoiceDef): ScriptingMenuRow {
    const label = this.languageService.translate(ext.labelKey);
    return menuItem(
      this.languageService.translate('scripting.editor.block.ext.row', { label }),
      'mic',
      ext.value === this.block().ext,
      this.setExt.bind(this, ext.value),
    );
  }

  private buildShotOptions(): PickerOption[] {
    return SHOT_SIZES.map(this.choiceOption.bind(this));
  }

  private buildTimeOptions(): PickerOption[] {
    return SCENE_TIMES.map(timeOption);
  }

  private choiceOption(choice: ChoiceDef): PickerOption {
    return { value: choice.value, label: this.languageService.translate(choice.labelKey) };
  }

  private buildDefinition(): BlockTypeDef {
    return BLOCK_TYPES[this.block().type];
  }

  private buildTypeLabel(): LanguageKey {
    return this.definition().labelKey;
  }

  private buildSpeaker(): CastMember | undefined {
    return speakerOf(this.ctx().cast, this.block().who);
  }

  private buildSpeakerClass(): string {
    return speakerClass(this.speaker());
  }

  private buildSelected(): boolean {
    return this.ctx().view.sel === this.block().id;
  }

  private buildHasLine(): boolean {
    return hasSpeaker(this.ctx().config, this.block().type);
  }

  private buildBlockClass(): string {
    const type = this.block().type;
    return type === 'narration' && this.hasLine() ? 'is-narration is-dialogue' : `is-${type}`;
  }

  private buildPlaceholderKey(): LanguageKey {
    const type = this.block().type;
    if (type === 'narration' && this.hasLine()) {
      return 'scripting.editor.block.narration';
    }
    return PLACEHOLDER_KEYS[type] ?? 'scripting.editor.block.content';
  }

  private buildSeconds(): string {
    return (this.block().ms / 1000).toFixed(1);
  }
}
