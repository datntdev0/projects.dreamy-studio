import { inject, Injectable } from '@angular/core';

import { ChapterRow } from './models/novel.models';
import { DerivedChapter, derivedChapters } from './models/scripting.models';
import { targetOf, usesTranslation } from './models/scripting.models';
import { NovelContextService } from './novel-context.service';
import { ProjectContextService } from './project-context.service';

function chapterIdOf(chapter: { id: string }): string {
  return chapter.id;
}

function isListedRow(ids: Set<string>, row: ChapterRow): boolean {
  return ids.has(row.id);
}

@Injectable({ providedIn: 'root' })
export class ProjectChaptersContextService {
  private readonly projects = inject(ProjectContextService);
  private readonly novels = inject(NovelContextService);
  private readonly translation = inject(NovelContextService).translation;

  chaptersOf(projectId: number): DerivedChapter[] {
    const project = this.projects.projectById(projectId);
    const novelId = project?.novelId ?? null;
    if (!project || novelId === null) {
      return [];
    }
    return derivedChapters({
      rows: this.novels.chaptersOf(novelId),
      translation: usesTranslation(project)
        ? this.translation.of(novelId, targetOf(project))
        : null,
    });
  }

  rowsOf(projectId: number): ChapterRow[] {
    const novelId = this.projects.projectById(projectId)?.novelId ?? null;
    if (novelId === null) {
      return [];
    }
    const ids = new Set(this.chaptersOf(projectId).map(chapterIdOf));
    return this.novels.chaptersOf(novelId).filter(isListedRow.bind(null, ids));
  }

  titlesOf(projectId: number): Record<string, string> {
    const titles: Record<string, string> = {};
    for (const chapter of this.chaptersOf(projectId)) {
      titles[chapter.id] = chapter.title;
    }
    return titles;
  }

  async ensureLoaded(projectId: number): Promise<void> {
    const project = this.projects.projectById(projectId);
    const novelId = project?.novelId ?? null;
    if (!project || novelId === null) {
      return;
    }
    await this.novels.loadChapters(novelId);
    if (usesTranslation(project)) {
      await this.translation.ensure(novelId, targetOf(project));
    }
  }
}
