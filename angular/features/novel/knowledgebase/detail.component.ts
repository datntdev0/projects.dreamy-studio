import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { KnowledgeEntity, KnowledgeFact, KnowledgeItem } from '@services/models/novel.models';
import { toNovelError } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { rangeText } from '@shared/utils/format';

import { NovelConfirmService } from '../novel.confirm.service';
import { NovelDialogsService } from '../novel.dialogs.service';
import { EntityTypeDef, KnowledgeIssue } from '../novel.knowledge.models';
import { chaptersOfItem, characterOf, factsAbout, factText } from '../novel.knowledge.rules';
import { isEntity, isFact, issuesOfItem, mapOf, nameOf } from '../novel.knowledge.rules';
import { personasOf, predicateLabel } from '../novel.knowledge.rules';
import { NovelKnowledgeService } from '../novel.knowledge.service';

export interface DetailLine {
  id: string;
  pred: string;
  value: string;
  other: string | null;
  outgoing: boolean;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-knowledge-detail',
  host: { class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './detail.component.html',
})
export class NovelKnowledgeDetail {
  private readonly knowledge = inject(NovelKnowledgeService);
  private readonly confirms = inject(NovelConfirmService);
  private readonly dialogs = inject(NovelDialogsService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);

  readonly novelId = input.required<number>();
  readonly item = input.required<KnowledgeItem>();

  readonly entity = computed(this.buildEntity.bind(this));
  readonly fact = computed(this.buildFact.bind(this));
  readonly scalars = computed(this.buildScalars.bind(this));
  readonly relations = computed(this.buildRelations.bind(this));
  readonly personas = computed(this.buildPersonas.bind(this));
  readonly character = computed(this.buildCharacter.bind(this));
  readonly issues = computed(this.buildIssues.bind(this));
  readonly title = computed(this.buildTitle.bind(this));
  readonly stale = computed(this.buildStale.bind(this));
  readonly quotes = computed(this.buildQuotes.bind(this));
  readonly factKind = computed(this.buildFactKind.bind(this));
  readonly typeDef = computed(this.buildTypeDef.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));

  go(id: string | null): void {
    if (id) {
      this.knowledge.select(this.novelId(), id);
    }
  }

  edit(): void {
    this.dialogs.openEdit(this.novelId(), [this.item().id]);
  }

  addFact(): void {
    this.dialogs.openAdd(this.novelId(), 'fact', [this.item().id]);
  }

  openReview(): void {
    this.knowledge.setTab(this.novelId(), 'review');
  }

  async remove(): Promise<void> {
    try {
      await this.confirms.deleteKnowledge(this.novelId(), [this.item().id], this.title());
    } catch (cause) {
      this.toasts.show(
        this.languageService.translate('common.errorGeneric', {
          detail: toNovelError(cause).detail,
        }),
        'danger',
      );
    }
  }

  private text(key: LanguageKey): string {
    return this.languageService.translate(key);
  }

  private items(): KnowledgeItem[] {
    return this.knowledge.of(this.novelId()).items;
  }

  private quoteOf(fact: KnowledgeFact): string {
    const quote = fact.ev[0]?.q;
    return quote ? `“${quote}”` : '—';
  }

  private lines(entity: KnowledgeEntity): DetailLine[] {
    const map = mapOf(this.items());
    const out: DetailLine[] = [];
    for (const fact of factsAbout(this.items(), entity.id)) {
      const outgoing = fact.subject === entity.id;
      const otherId = outgoing ? fact.object : fact.subject;
      const value = otherId === null ? this.quoteOf(fact) : nameOf(map, otherId);
      out.push({
        id: fact.id,
        pred: predicateLabel(this.knowledge.ontology(), fact.pred, this.text.bind(this)),
        value,
        other: otherId,
        outgoing,
      });
    }
    return out;
  }

  private buildEntity(): KnowledgeEntity | null {
    const item = this.item();
    return isEntity(item) ? item : null;
  }

  private buildFact(): KnowledgeFact | null {
    const item = this.item();
    return isFact(item) ? item : null;
  }

  private buildScalars(): DetailLine[] {
    const entity = this.entity();
    return entity ? this.lines(entity).filter((line) => line.other === null) : [];
  }

  private buildRelations(): DetailLine[] {
    const entity = this.entity();
    return entity
      ? this.lines(entity).filter((line) => line.other !== null && !this.isPersonaLink(line.id))
      : [];
  }

  private isPersonaLink(factId: string): boolean {
    const fact = this.items().find((item) => item.id === factId);
    return fact !== undefined && isFact(fact) && fact.pred === 'persona_of';
  }

  private buildPersonas(): KnowledgeEntity[] {
    const entity = this.entity();
    return entity && entity.type === 'character' ? personasOf(this.items(), entity.id) : [];
  }

  private buildCharacter(): KnowledgeEntity | null {
    const entity = this.entity();
    return entity && entity.type === 'persona'
      ? (characterOf(this.items(), entity.id) ?? null)
      : null;
  }

  private buildIssues(): KnowledgeIssue[] {
    const open = this.knowledge.issuesOf(this.novelId());
    const item = this.item();
    const own = issuesOfItem(open, item.id);
    const related = isEntity(item)
      ? factsAbout(this.items(), item.id).flatMap((fact) => issuesOfItem(open, fact.id))
      : [];
    return [...own, ...related.filter((issue) => !own.some((entry) => entry.id === issue.id))];
  }

  private buildTitle(): string {
    const item = this.item();
    return isEntity(item)
      ? item.name
      : factText(this.knowledge.ontology(), mapOf(this.items()), item, this.text.bind(this));
  }

  private buildStale(): string {
    const chapters = this.item().stale;
    return chapters.length > 0
      ? this.languageService.translate('novel.knowledge.check.stale', {
          chapters: chapters.join(', '),
        })
      : '';
  }

  private buildQuotes(): string[] {
    const fact = this.fact();
    return fact && fact.object === null ? fact.ev.map((evidence) => evidence.q) : [];
  }

  private buildFactKind(): LanguageKey {
    const fact = this.fact();
    const kind = fact
      ? (this.knowledge.ontology().predicateDef(fact.pred)?.kind ??
        (fact.object === null ? 'scalar' : 'relationship'))
      : 'scalar';
    return kind === 'scalar' ? 'novel.knowledge.fact.scalar' : 'novel.knowledge.fact.relationship';
  }

  private buildTypeDef(): EntityTypeDef | null {
    const entity = this.entity();
    return entity ? (this.knowledge.ontology().typeDef(entity.type) ?? null) : null;
  }

  private buildChapters(): string {
    return rangeText(chaptersOfItem(this.item()));
  }

  endName(id: string | null): string {
    return nameOf(mapOf(this.items()), id);
  }

  predText(pred: string): string {
    return predicateLabel(this.knowledge.ontology(), pred, this.text.bind(this));
  }
}
