import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Cover } from '@components/cover';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { TabsService } from '@layout/tabs.service';
import { displayName, NovelSummary, TargetLang } from '@services/models/novel.models';
import { targetsOf } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { NovelTranslateDialog } from '../_dialogs/translate.dialog';
import { NovelDictionaryService } from '../novel.dictionary.service';
import { langPickerOptions } from '../novel.rules';
import { NovelService } from '../novel.service';
import { TranslationStep, TranslationView } from '../novel.translation.models';
import { STEP_HINT_KEYS, STEP_ICONS, STEP_LABEL_KEYS, stepIndex } from '../novel.translation.rules';
import { TRANSLATION_STEPS } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';
import { NovelTranslationChapters } from './chapters.component';
import { NovelGuidelines } from './guidelines.component';
import { NovelResult } from './result.component';
import { NovelWarnings } from './warnings.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-translation-panel',
  host: { class: 'contents' },
  imports: [
    Cover,
    Icon,
    Picker,
    CoreModule,
    NovelGuidelines,
    NovelTranslationChapters,
    NovelResult,
    NovelWarnings,
    NovelTranslateDialog,
  ],
  templateUrl: './container.panel.html',
})
export class NovelTranslationPanel {
  private readonly dictionary = inject(NovelDictionaryService);
  private readonly languageService = inject(LanguageService);
  private readonly novels = inject(NovelService);
  private readonly tabs = inject(TabsService);

  readonly translation = inject(NovelTranslationService);
  readonly novelId = input.required<number>();
  readonly steps = TRANSLATION_STEPS;
  readonly icons = STEP_ICONS;

  readonly novel = computed(this.findNovel.bind(this));
  readonly cover = computed(this.buildCover.bind(this));
  readonly target = computed(this.buildTarget.bind(this));
  readonly targets = computed(this.buildTargets.bind(this));
  readonly targetOptions = computed(this.buildTargetOptions.bind(this));
  readonly view = computed(this.buildView.bind(this));
  readonly index = computed(this.buildIndex.bind(this));
  readonly termCount = computed(this.buildTermCount.bind(this));
  readonly hasChapters = computed(this.buildHasChapters.bind(this));

  constructor() {
    effect(this.syncNovel.bind(this));
    effect(this.syncCover.bind(this));
  }

  nameOf(novel: NovelSummary): string {
    return displayName(novel);
  }

  onTarget(target: string): void {
    this.translation.setTarget(this.novelId(), target as TargetLang);
  }

  labelKey(step: TranslationStep): LanguageKey {
    return STEP_LABEL_KEYS[step];
  }

  hintKey(step: TranslationStep): LanguageKey {
    return STEP_HINT_KEYS[step];
  }

  previous(): TranslationStep | null {
    return this.steps[this.index() - 1] ?? null;
  }

  following(): TranslationStep | null {
    return this.steps[this.index() + 1] ?? null;
  }

  go(step: TranslationStep): void {
    this.translation.setStep(this.novelId(), step);
  }

  openDictionary(novel: NovelSummary): void {
    this.tabs.openNovelTool('dictionary', novel.id, displayName(novel));
  }

  summary(step: TranslationStep): string {
    const id = this.novelId();
    const total = this.novels.chaptersOf(id).length;
    const review = this.translation.reviewCountOf(id);
    const warnings = this.translation.warningsOf(id).length;
    switch (step) {
      case 'guide':
        return this.languageService.translate(
          this.translation.of(id).guidelines
            ? 'novel.translation.summary.guideSet'
            : 'novel.translation.summary.guideEmpty',
        );
      case 'trans':
        return this.translation.isTranslating(id)
          ? this.languageService.translate('novel.translation.summary.running')
          : this.languageService.translate('novel.translation.summary.trans', {
              done: this.translation.translatedCountOf(id),
              total,
            });
      case 'result':
        return review
          ? this.languageService.translate('novel.translation.summary.review', { count: review })
          : this.languageService.translate('novel.translation.summary.reviewed');
      case 'warn':
        return warnings
          ? this.languageService.translate('novel.translation.summary.warn', { count: warnings })
          : this.languageService.translate('novel.translation.summary.none');
    }
  }

  isWarn(step: TranslationStep): boolean {
    const id = this.novelId();
    return (
      (step === 'warn' && this.translation.warningsOf(id).length > 0) ||
      (step === 'result' && this.translation.reviewCountOf(id) > 0)
    );
  }

  isRunning(step: TranslationStep): boolean {
    return step === 'trans' && this.translation.isTranslating(this.novelId());
  }

  private findNovel(): NovelSummary | null {
    return this.novels.novelById(this.novelId()) ?? null;
  }

  private buildCover(): string {
    const novel = this.novel();
    return novel ? (this.novels.coverUrl(novel) ?? '') : '';
  }

  private buildTarget(): TargetLang {
    return this.translation.targetOf(this.novelId());
  }

  private buildTargets(): TargetLang[] {
    return targetsOf(this.novel()?.lang);
  }

  private buildTargetOptions(): PickerOption[] {
    return langPickerOptions(this.targets(), this.languageService);
  }

  private buildView(): TranslationView {
    return this.translation.viewOf(this.novelId());
  }

  private buildIndex(): number {
    return stepIndex(this.view().step);
  }

  private buildTermCount(): number {
    return this.dictionary.of(this.novelId()).length;
  }

  private buildHasChapters(): boolean {
    return this.novels.chaptersOf(this.novelId()).length > 0;
  }

  private syncNovel(): void {
    const id = this.novelId();
    const target = this.translation.targetOf(id);
    untracked(this.openNovel.bind(this, id, target));
  }

  private openNovel(id: number, target: TargetLang): void {
    void this.dictionary.ensure(id);
    void this.translation.ensure(id, target);
  }

  private syncCover(): void {
    const novel = this.novel();
    if (novel) {
      this.novels.ensureCover(novel);
    }
  }
}
