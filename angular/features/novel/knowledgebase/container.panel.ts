import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker } from '@components/picker';
import { KnowledgeLang, NovelLang, NovelSummary } from '@services/models/novel.models';
import { targetsOf } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { NovelProgressFrac } from '../_components/progress-frac.component';
import { NovelAnalyzeDialog } from '../_dialogs/analyze.dialog';
import { NovelEditorDialog } from '../_dialogs/editor.dialog';
import { NovelDialogsService } from '../novel.dialogs.service';
import { KnowledgeTab, KnowledgeView } from '../novel.knowledge.models';
import { errorCount } from '../novel.knowledge.rules';
import { NovelKnowledgeService } from '../novel.knowledge.service';
import { NOVEL_LANG_KEYS } from '../novel.rules';
import { NovelService } from '../novel.service';
import { NovelKnowledgeGraph } from './graph.component';
import { NovelKnowledgeList } from './list.component';
import { NovelKnowledgeReview } from './review.component';

export interface KnowledgeLangOption {
  value: KnowledgeLang;
  label: string;
}

const TABS: KnowledgeTab[] = ['graph', 'list', 'review'];
const TAB_ICONS: Record<KnowledgeTab, string> = { graph: 'nodes', list: 'list', review: 'shield' };
const TAB_KEYS: Record<KnowledgeTab, LanguageKey> = {
  graph: 'novel.knowledge.tab.graph',
  list: 'novel.knowledge.tab.list',
  review: 'novel.knowledge.tab.review',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-knowledge-panel',
  host: { class: 'contents' },
  imports: [
    Icon,
    Picker,
    CoreModule,
    NovelProgressFrac,
    NovelKnowledgeGraph,
    NovelKnowledgeList,
    NovelKnowledgeReview,
    NovelAnalyzeDialog,
    NovelEditorDialog,
  ],
  templateUrl: './container.panel.html',
})
export class NovelKnowledgePanel {
  private readonly novels = inject(NovelService);
  private readonly dialogs = inject(NovelDialogsService);
  private readonly languageService = inject(LanguageService);

  readonly knowledge = inject(NovelKnowledgeService);
  readonly novelId = input.required<number>();
  readonly tabs = TABS;

  readonly novel = computed(this.findNovel.bind(this));
  readonly view = computed(this.buildView.bind(this));
  readonly langs = computed(this.buildLangs.bind(this));
  readonly total = computed(this.buildTotal.bind(this));
  readonly analyzed = computed(this.buildAnalyzed.bind(this));
  readonly open = computed(this.buildOpen.bind(this));
  readonly errors = computed(this.buildErrors.bind(this));
  readonly blank = computed(this.buildBlank.bind(this));
  readonly running = computed(this.buildRunning.bind(this));

  constructor() {
    effect(this.syncNovel.bind(this));
  }

  tabIcon(tab: KnowledgeTab): string {
    return TAB_ICONS[tab];
  }

  tabKey(tab: KnowledgeTab): LanguageKey {
    return TAB_KEYS[tab];
  }

  go(tab: KnowledgeTab): void {
    this.knowledge.setTab(this.novelId(), tab);
  }

  onLang(value: string): void {
    this.knowledge.setLang(this.novelId(), value as KnowledgeLang);
  }

  analyze(): void {
    this.dialogs.openAnalyze(this.novelId());
  }

  private findNovel(): NovelSummary | null {
    return this.novels.novelById(this.novelId()) ?? null;
  }

  private buildView(): KnowledgeView {
    return this.knowledge.viewOf(this.novelId());
  }

  private buildLangs(): KnowledgeLangOption[] {
    const novel = this.novel();
    if (!novel) {
      return [];
    }
    const out: KnowledgeLangOption[] = [
      { value: 'src', label: this.langLabel('novel.knowledge.lang.src', novel.lang) },
    ];
    for (const target of targetsOf(novel.lang)) {
      out.push({ value: target, label: this.langLabel('novel.knowledge.lang.tr', target) });
    }
    return out;
  }

  private langLabel(key: LanguageKey, lang: NovelLang): string {
    return this.languageService.translate(key, {
      lang: this.languageService.translate(NOVEL_LANG_KEYS[lang]),
    });
  }

  private buildTotal(): number {
    return this.novels.chaptersOf(this.novelId()).length;
  }

  private buildAnalyzed(): number {
    return this.knowledge.analyzedCountOf(this.novelId());
  }

  private buildOpen(): number {
    return this.knowledge.issuesOf(this.novelId()).length;
  }

  private buildErrors(): number {
    return errorCount(this.knowledge.issuesOf(this.novelId()));
  }

  private buildBlank(): boolean {
    return this.knowledge.of(this.novelId()).items.length === 0;
  }

  private buildRunning(): boolean {
    return this.knowledge.isRunning(this.novelId());
  }

  private syncNovel(): void {
    const id = this.novelId();
    untracked(this.openNovel.bind(this, id));
  }

  private openNovel(id: number): void {
    void this.knowledge.ensure(id);
  }
}
