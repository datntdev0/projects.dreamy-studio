import { ChangeDetectionStrategy, Component, computed, HostListener, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { Home } from '@features/home/components/home.component';
import { LibraryCollectionPanel } from '@features/library/collection/container.panel';
import { LibraryImagesPanel } from '@features/library/images/container.panel';
import { LibraryVoiceService } from '@features/library/library.voices.service';
import { LibraryManagementPanel } from '@features/library/management/container.panel';
import { LibraryPromptsPanel } from '@features/library/prompts/container.panel';
import { LibraryPronunciationsPanel } from '@features/library/pronunciations/container.panel';
import { LibrarySoundsPanel } from '@features/library/sounds/container.panel';
import { LibraryVideosPanel } from '@features/library/videos/container.panel';
import { LibraryVoicesPanel } from '@features/library/voices/container.panel';
import { NovelContainerPanel } from '@features/novel/chapters/container.panel';
import { NovelDictionaryPanel } from '@features/novel/dictionary/container.panel';
import { NovelKnowledgePanel } from '@features/novel/knowledgebase/container.panel';
import { NovelManagementPanel } from '@features/novel/management/container.panel';
import { NovelTranslationPanel } from '@features/novel/translation/container.panel';
import { PipelineHistoryPanel } from '@features/pipeline/history/container.panel';
import { ProjectManagementPanel } from '@features/project/management/container.panel';
import { ProjectModulePanel } from '@features/project/module/container.panel';
import { ProjectOverviewPanel } from '@features/project/overview/container.panel';
import { moduleLabelKey } from '@features/project/project.rules';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { Bottom } from '../bottom/bottom';
import { EditorTab } from '../layout.models';
import { LayoutService } from '../layout.service';
import { TabsService } from '../tabs.service';
import { EditorTabDrag } from './tab-drag.directive';
import { EditorTabMenu } from './tab-menu';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-editor',
  host: { class: 'contents' },
  imports: [
    Icon,
    CoreModule,
    Bottom,
    EditorTabDrag,
    EditorTabMenu,
    NovelContainerPanel,
    NovelDictionaryPanel,
    NovelKnowledgePanel,
    NovelTranslationPanel,
    NovelManagementPanel,
    ProjectManagementPanel,
    ProjectOverviewPanel,
    ProjectModulePanel,
    LibraryManagementPanel,
    LibraryCollectionPanel,
    LibraryImagesPanel,
    LibrarySoundsPanel,
    LibraryVideosPanel,
    LibraryPromptsPanel,
    LibraryVoicesPanel,
    LibraryPronunciationsPanel,
    PipelineHistoryPanel,
    Home,
  ],
  templateUrl: './editor.html',
})
export class Editor {
  private readonly languageService = inject(LanguageService);

  readonly layout = inject(LayoutService);
  readonly tabs = inject(TabsService);
  readonly voices = inject(LibraryVoiceService);
  readonly workspace = inject(WorkspaceContextService).current;
  readonly crumbSection = computed(this.sectionOf.bind(this));
  readonly crumbCurrent = computed(this.currentOf.bind(this));

  tabLabel(tab: EditorTab): string {
    if (tab.kind === 'dictionary') {
      return this.languageService.translate('tabs.novel.dictionary', { name: tab.title });
    }
    if (tab.kind === 'translation') {
      return this.languageService.translate('tabs.novel.translation', { name: tab.title });
    }
    if (tab.kind === 'knowledge') {
      return this.languageService.translate('tabs.novel.knowledge', { name: tab.title });
    }
    if (tab.kind === 'module' && tab.moduleId) {
      return this.languageService.translate('tabs.project.module', {
        module: this.languageService.translate(moduleLabelKey(tab.moduleId)),
        name: tab.title,
      });
    }
    return tab.labelKey ? this.languageService.translate(tab.labelKey) : tab.title;
  }

  activate(id: string): void {
    this.tabs.activate(id);
  }

  closeTab(event: Event, id: string): void {
    event.stopPropagation();
    this.tabs.close(id);
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'w') {
      event.preventDefault();
      this.tabs.close(this.tabs.activeId());
    }
  }

  private sectionOf(): string | null {
    const tab = this.tabs.active();
    if (tab.kind === 'novels') {
      return this.languageService.translate('main.rail.novels');
    }
    if (tab.kind === 'projects' || tab.kind === 'project') {
      return this.languageService.translate('main.rail.projects');
    }
    if (tab.kind === 'collection') {
      return this.languageService.translate('library.collections');
    }
    if (
      tab.kind === 'images' ||
      tab.kind === 'sounds' ||
      tab.kind === 'videos' ||
      tab.kind === 'prompts' ||
      tab.kind === 'voices' ||
      tab.kind === 'collections'
    ) {
      return this.languageService.translate('common.library');
    }
    return tab.kind === 'novel' ||
      tab.kind === 'dictionary' ||
      tab.kind === 'translation' ||
      tab.kind === 'knowledge' ||
      tab.kind === 'module'
      ? tab.title
      : null;
  }

  private currentOf(): string {
    const tab = this.tabs.active();
    if (tab.kind === 'project' || tab.kind === 'collection') {
      return tab.title;
    }
    if (tab.kind === 'module' && tab.moduleId) {
      return this.languageService.translate(moduleLabelKey(tab.moduleId));
    }
    if (tab.kind === 'dictionary') {
      return this.languageService.translate('novel.explorer.dictionary');
    }
    if (tab.kind === 'translation') {
      return this.languageService.translate('common.translate');
    }
    if (tab.kind === 'knowledge') {
      return this.languageService.translate('novel.explorer.knowledge');
    }
    return tab.kind === 'novel'
      ? this.languageService.translate('tabs.novel.title')
      : this.tabLabel(tab);
  }
}
