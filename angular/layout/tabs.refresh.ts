import { EnvironmentProviders, inject, Injectable, provideAppInitializer } from '@angular/core';
import { Signal } from '@angular/core';
import { LibraryImageService } from '@features/library/library.images.service';
import { LibraryPromptService } from '@features/library/library.prompts.service';
import { LibraryService } from '@features/library/library.service';
import { LibrarySoundService } from '@features/library/library.sounds.service';
import { LibraryVideoService } from '@features/library/library.videos.service';
import { LibraryVoiceService } from '@features/library/library.voices.service';
import { NovelChaptersService } from '@features/novel/novel.chapters.service';
import { CanvasService } from '@features/production/canvas/canvas.service';
import { NovelContextService } from '@services/novel-context.service';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { AudiobookContextService } from '@services/production-audiobook-context.service';
import { ProjectContextService } from '@services/project-context.service';

import { EditorTab, EditorTabKind } from './layout.models';
import { TabsService } from './tabs.service';

interface ListSource {
  readonly loaded: Signal<boolean>;
  load(): Promise<void>;
}

@Injectable({ providedIn: 'root' })
export class TabsRefreshService {
  private readonly tabs = inject(TabsService);
  private readonly novels = inject(NovelContextService);
  private readonly reader = inject(NovelChaptersService);
  private readonly translation = inject(NovelContextService).translation;
  private readonly dictionary = inject(NovelContextService).dictionary;
  private readonly knowledge = inject(NovelContextService).knowledge;
  private readonly projects = inject(ProjectContextService);
  private readonly scripting = inject(ScriptingContextService);
  private readonly audiobook = inject(AudiobookContextService);
  private readonly canvas = inject(CanvasService);
  private readonly library = inject(LibraryService);
  private readonly images = inject(LibraryImageService);
  private readonly sounds = inject(LibrarySoundService);
  private readonly videos = inject(LibraryVideoService);
  private readonly prompts = inject(LibraryPromptService);
  private readonly voices = inject(LibraryVoiceService);

  private readonly lists: Partial<Record<EditorTabKind, ListSource[]>> = {
    novels: [this.novels],
    projects: [this.projects],
    images: [this.images],
    sounds: [this.sounds],
    videos: [this.videos],
    prompts: [this.prompts],
    voices: [this.voices],
    collections: [this.library],
    collection: [this.library, this.images, this.sounds, this.videos, this.prompts, this.voices],
  };

  constructor() {
    this.tabs.onReopen(this.refresh.bind(this));
  }

  private refresh(tab: EditorTab): void {
    if (tab.novelId !== null) {
      this.refreshNovel(tab.novelId);
      return;
    }
    if (tab.projectId !== null) {
      void this.refreshProject(tab.projectId);
      return;
    }
    this.refreshLists(this.lists[tab.kind] ?? []);
  }

  private refreshNovel(novelId: number): void {
    this.reader.release(novelId);
    void this.translation.reload(novelId);
    void this.dictionary.load(novelId);
    void this.knowledge.reload(novelId);
  }

  private async refreshProject(projectId: number): Promise<void> {
    void this.projects.load();
    void this.projects.refreshModules(projectId);
    await this.scripting.reload(projectId);
    await this.audiobook.reload(projectId);
    await this.canvas.reload(projectId);
  }

  private refreshLists(sources: ListSource[]): void {
    for (const source of sources) {
      if (source.loaded()) {
        void source.load();
      }
    }
  }
}

export function provideTabsRefresh(): EnvironmentProviders {
  return provideAppInitializer(initTabsRefresh);
}

function initTabsRefresh(): void {
  inject(TabsRefreshService);
}
