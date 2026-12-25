import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { input, signal, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { DictEntryType, DictTerm, TargetLang } from '@services/models/novel.models';
import { targetsOf, TermPassage } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';
import { formatCount } from '@shared/utils/format';

import { NovelDictionaryActionsService } from '../novel.dictionary.actions.service';
import { DICT_TYPE_KEYS, DICT_TYPES } from '../novel.dictionary.rules';
import { NovelDictionaryService } from '../novel.dictionary.service';
import { NOVEL_LANG_KEYS } from '../novel.rules';
import { NovelService } from '../novel.service';
import { NovelTranslationService } from '../novel.translation.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-dictionary-inspector',
  imports: [Icon, Picker, CoreModule],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'novel-dictionary-inspector' },
})
export class NovelDictionaryInspector {
  private readonly dictionary = inject(NovelDictionaryService);
  private readonly languageService = inject(LanguageService);
  private readonly novels = inject(NovelService);
  private readonly translation = inject(NovelTranslationService);
  private ticket = 0;

  readonly actions = inject(NovelDictionaryActionsService);
  readonly novelId = input.required<number>();
  readonly passages = signal<TermPassage[]>([]);
  readonly searched = signal(false);

  readonly count = computed(this.buildCount.bind(this));
  readonly flagged = computed(this.buildFlagged.bind(this));
  readonly source = computed(this.buildSource.bind(this));
  readonly target = computed(this.buildTarget.bind(this));
  readonly targets = computed(this.buildTargets.bind(this));
  readonly term = computed(this.buildTerm.bind(this));
  readonly translating = computed(this.buildTranslating.bind(this));
  readonly typeOptions = computed(this.buildTypeOptions.bind(this));

  constructor() {
    effect(this.syncPassages.bind(this));
  }

  langKey(lang: TargetLang): LanguageKey {
    return NOVEL_LANG_KEYS[lang];
  }

  noteOf(term: DictTerm): string {
    return term.translations[this.target()]?.note ?? '';
  }

  onNote(term: DictTerm, event: Event): void {
    const note = fieldValue(event).trim();
    if (note !== this.noteOf(term)) {
      void this.actions.translate(this.novelId(), term, this.target(), { note });
    }
  }

  onTranslation(term: DictTerm, lang: TargetLang, event: Event): void {
    const dst = fieldValue(event).trim();
    if (dst !== this.translationOf(term, lang)) {
      void this.actions.translate(this.novelId(), term, lang, { dst });
    }
  }

  onType(term: DictTerm, type: string): void {
    void this.actions.update(this.novelId(), term, { type: type as DictEntryType });
  }

  translationOf(term: DictTerm, lang: TargetLang): string {
    return term.translations[lang]?.dst ?? '';
  }

  private buildCount(): string {
    return formatCount(this.dictionary.countsOf(this.novelId())[this.source()] ?? 0);
  }

  private buildFlagged(): number {
    const term = this.term();
    return term ? this.dictionary.warningsOf(this.novelId(), term).length : 0;
  }

  private buildSource(): string {
    return this.term()?.src ?? '';
  }

  private buildTarget(): TargetLang {
    return this.dictionary.targetOf(this.novelId());
  }

  private buildTargets(): TargetLang[] {
    return targetsOf(this.novels.novelById(this.novelId())?.lang);
  }

  private buildTerm(): DictTerm | null {
    return this.dictionary.selectedOf(this.novelId());
  }

  private buildTranslating(): boolean {
    return this.translation.isTranslating(this.novelId());
  }

  private buildTypeOptions(): PickerOption[] {
    return toPickerOptions(DICT_TYPES, this.typeLabel.bind(this));
  }

  private async loadPassages(novelId: number, src: string): Promise<void> {
    this.ticket += 1;
    const ticket = this.ticket;
    this.passages.set([]);
    this.searched.set(false);
    if (!src) {
      return;
    }
    let passages: TermPassage[] = [];
    try {
      passages = (await this.dictionary.passages(novelId, src)) ?? [];
    } catch {
      passages = [];
    }
    if (ticket === this.ticket) {
      this.passages.set(passages);
      this.searched.set(true);
    }
  }

  private syncPassages(): void {
    this.target();
    untracked(this.loadPassages.bind(this, this.novelId(), this.source()));
  }

  private typeLabel(type: DictEntryType): string {
    return this.languageService.translate(DICT_TYPE_KEYS[type]);
  }
}
