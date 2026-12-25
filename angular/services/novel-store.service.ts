import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { DictTerm, TermPassage } from './models/novel.models';
import { ChapterMatch, ChapterRow, DictChange, DictDraft } from './models/novel.models';
import { ExportSummary, InspectEvent, KnowledgeEdit } from './models/novel.models';
import { KnowledgeEditResult, KnowledgeLang, NovelInput, NovelPatch } from './models/novel.models';
import { NovelSummary, PackageSummary, ParagraphRow, TargetLang } from './models/novel.models';
import { TranslationWarning, TranslationWrite, WireChapter } from './models/novel.models';
import { WireKnowledge, WireTranslation, WireWarning } from './models/novel.models';

const DISMISS_COMMANDS: Record<DismissableWarningKind, string> = {
  source: 'novel_translation_passage_dismiss',
  dict: 'novel_translation_entry_dismiss',
};

export type DismissableWarningKind = Exclude<TranslationWarning['kind'], 'note'>;

@Injectable({ providedIn: 'root' })
export class NovelStoreService {
  private readonly ipc = inject(DesktopIpcService);

  novelList(): Promise<NovelSummary[]> {
    return this.ipc.invoke<NovelSummary[]>('novel_list');
  }

  novelCreate(input: NovelInput): Promise<NovelSummary> {
    return this.ipc.invoke<NovelSummary>('novel_create', { input });
  }

  novelUpdate(id: number, patch: NovelPatch): Promise<NovelSummary> {
    return this.ipc.invoke<NovelSummary>('novel_update', { id, patch });
  }

  novelDelete(ids: number[]): Promise<number> {
    return this.ipc.invoke<number>('novel_delete', { ids });
  }

  novelCoverGet(id: number): Promise<string | null> {
    return this.ipc.invoke<string | null>('novel_cover_get', { id });
  }

  novelCoverSet(id: number, dataUrl: string): Promise<NovelSummary> {
    return this.ipc.invoke<NovelSummary>('novel_cover_set', { id, dataUrl });
  }

  novelCoverClear(id: number): Promise<NovelSummary> {
    return this.ipc.invoke<NovelSummary>('novel_cover_clear', { id });
  }

  novelSearch(novelId: number, query: string): Promise<ChapterMatch[]> {
    return this.ipc.invoke<ChapterMatch[]>('novel_search', { novelId, query });
  }

  chapterList(novelId: number): Promise<ChapterRow[]> {
    return this.ipc.invoke<ChapterRow[]>('novel_chapters', { novelId });
  }

  chapterAdd(novelId: number, title: string, afterSeq: number | null): Promise<ChapterRow> {
    return this.ipc.invoke<ChapterRow>('novel_chapter_add', { novelId, title, afterSeq });
  }

  chapterDelete(novelId: number, chapterId: string): Promise<ChapterRow[]> {
    return this.ipc.invoke<ChapterRow[]>('novel_chapter_delete', { novelId, chapterId });
  }

  chapterMove(novelId: number, chapterId: string, toSeq: number): Promise<ChapterRow[]> {
    return this.ipc.invoke<ChapterRow[]>('novel_chapter_move', { novelId, chapterId, toSeq });
  }

  chapterRead(novelId: number, chapterId: string): Promise<ParagraphRow[]> {
    return this.ipc.invoke<ParagraphRow[]>('novel_chapter_read', { novelId, chapterId });
  }

  chapterRename(novelId: number, chapterId: string, title: string): Promise<ChapterRow> {
    return this.ipc.invoke<ChapterRow>('novel_chapter_rename', { novelId, chapterId, title });
  }

  chapterWrite(novelId: number, chapterId: string, text: string): Promise<ChapterRow> {
    return this.ipc.invoke<ChapterRow>('novel_chapter_write', { novelId, chapterId, text });
  }

  packagePick(): Promise<string | null> {
    return this.ipc.invoke<string | null>('novel_package_pick');
  }

  packageInspect(path: string, onEvent: (event: InspectEvent) => void): Promise<PackageSummary> {
    return this.ipc.invoke<PackageSummary>('novel_package_inspect', {
      path,
      onEvent: this.ipc.channel<InspectEvent>(onEvent),
    });
  }

  packageImport(path: string, meta: NovelInput): Promise<NovelSummary> {
    return this.ipc.invoke<NovelSummary>('novel_package_import', { path, meta });
  }

  packageSavePick(fileName: string): Promise<string | null> {
    return this.ipc.invoke<string | null>('novel_package_save_pick', { fileName });
  }

  packageExport(id: number, path: string): Promise<ExportSummary> {
    return this.ipc.invoke<ExportSummary>('novel_package_export', { id, path });
  }

  translationGet(novelId: number, target: TargetLang): Promise<WireTranslation> {
    return this.ipc.invoke<WireTranslation>('novel_translation_get', { novelId, target });
  }

  translationWarnings(novelId: number, target: TargetLang): Promise<WireWarning[]> {
    return this.ipc.invoke<WireWarning[]>('novel_translation_warnings', { novelId, target });
  }

  translationGuidelinesSave(novelId: number, target: TargetLang, text: string): Promise<boolean> {
    return this.ipc.invoke<boolean>('novel_translation_guidelines_save', { novelId, target, text });
  }

  translationChapterWrite(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    input: TranslationWrite,
  ): Promise<WireChapter | null> {
    return this.ipc.invoke<WireChapter | null>('novel_translation_chapter_write', {
      novelId,
      target,
      chapterId,
      input,
    });
  }

  translationPassageSave(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    n: number,
    text: string,
  ): Promise<WireChapter> {
    return this.ipc.invoke<WireChapter>('novel_translation_passage_save', {
      novelId,
      target,
      chapterId,
      n,
      text,
    });
  }

  translationNoteSave(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    n: number,
    text: string,
  ): Promise<WireChapter> {
    return this.ipc.invoke<WireChapter>('novel_translation_note_save', {
      novelId,
      target,
      chapterId,
      n,
      text,
    });
  }

  translationWarningDismiss(
    novelId: number,
    target: TargetLang,
    kind: DismissableWarningKind,
    warning: TranslationWarning,
  ): Promise<WireChapter> {
    return this.ipc.invoke<WireChapter>(DISMISS_COMMANDS[kind], {
      novelId,
      target,
      chapterId: warning.chapterId,
      n: warning.n,
      entryId: warning.entryId,
    });
  }

  translationDictAdd(novelId: number, target: TargetLang, draft: DictDraft): Promise<DictChange> {
    return this.ipc.invoke<DictChange>('novel_translation_dict_add', {
      novelId,
      target,
      input: draft,
    });
  }

  translationDictUpdate(
    novelId: number,
    id: number,
    patch: Partial<DictDraft>,
  ): Promise<DictChange> {
    return this.ipc.invoke<DictChange>('novel_translation_dict_update', { novelId, id, patch });
  }

  translationDictDelete(novelId: number, id: number): Promise<void> {
    return this.ipc.invoke<void>('novel_translation_dict_delete', { novelId, id });
  }

  translationDictClear(novelId: number): Promise<void> {
    return this.ipc.invoke<void>('novel_translation_dict_clear', { novelId });
  }

  translationDictCounts(novelId: number): Promise<Record<string, number>> {
    return this.ipc.invoke<Record<string, number>>('novel_translation_dict_counts', { novelId });
  }

  translationDictExclude(novelId: number, target: TargetLang, input: DictDraft): Promise<void> {
    return this.ipc.invoke<void>('novel_translation_dict_exclude', { novelId, target, input });
  }

  translationDictPassages(
    novelId: number,
    target: TargetLang,
    src: string,
  ): Promise<TermPassage[]> {
    return this.ipc.invoke<TermPassage[]>('novel_translation_dict_passages', {
      novelId,
      target,
      src,
    });
  }

  translationDictRestore(novelId: number, src: string): Promise<void> {
    return this.ipc.invoke<void>('novel_translation_dict_restore', { novelId, src });
  }

  translationDictTerms(novelId: number): Promise<DictTerm[]> {
    return this.ipc.invoke<DictTerm[]>('novel_translation_dict_terms', { novelId });
  }

  translationClear(novelId: number): Promise<void> {
    return this.ipc.invoke<void>('novel_translation_clear', { novelId });
  }

  knowledgeGet(novelId: number, lang: KnowledgeLang): Promise<WireKnowledge> {
    return this.ipc.invoke<WireKnowledge>('novel_knowledge_get', { novelId, lang });
  }

  knowledgeClear(novelId: number): Promise<void> {
    return this.ipc.invoke<void>('novel_knowledge_clear', { novelId });
  }

  knowledgeEdit(
    novelId: number,
    lang: KnowledgeLang,
    edits: KnowledgeEdit[],
  ): Promise<KnowledgeEditResult> {
    return this.ipc.invoke<KnowledgeEditResult>('novel_knowledge_edit', { novelId, lang, edits });
  }

  knowledgeStaleAccept(
    novelId: number,
    lang: KnowledgeLang,
    chapters: number[],
  ): Promise<WireKnowledge> {
    return this.ipc.invoke<WireKnowledge>('novel_knowledge_stale_accept', {
      novelId,
      lang,
      chapters,
    });
  }
}
