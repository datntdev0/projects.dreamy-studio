import { ChangeDetectionStrategy, Component, computed, HostListener, inject } from '@angular/core';
import { signal } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { NovelConfirmService } from '@features/novel/novel.confirm.service';
import { ExporterDialogsService } from '@features/postproduction/exporter/exporter.dialogs.service';
import { LookbookDialogsService } from '@features/preproduction/lookbook/lookbook.dialogs.service';
import { ScriptingDialogsService } from '@features/preproduction/scripting/scripting.dialogs.service';
import { AudiobookDialogsService } from '@features/production/audiobook/audiobook.dialogs.service';
import { StorybookDialogsService } from '@features/production/storybook/storybook.dialogs.service';
import { ProjectConfirmService } from '@features/project/project.confirm.service';
import { ProjectModule } from '@features/project/project.models';
import { isModuleEnabled, projectModule } from '@features/project/project.rules';
import { SettingsService } from '@features/settings/settings.service';
import { WorkspaceDialogsService } from '@features/workspace/workspace.dialogs.service';
import { displayName, NovelSummary } from '@services/models/novel.models';
import { ProjectModuleId, ProjectSummary } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { ProjectCatalogService } from '@services/project-catalog.service';
import { ProjectContextService } from '@services/project-context.service';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { CoreModule } from '@shared/core.module';
import { Language, LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ThemeService } from '@shared/theme/theme.service';

import { NovelToolKind } from '../layout.models';
import { LayoutService } from '../layout.service';
import { TabsService } from '../tabs.service';

type TitlebarMenu = 'file' | 'edit' | 'view' | 'run';

interface ProjectModuleItem {
  module: ProjectModule;
  blockedKey: LanguageKey | null;
}

type ProjectClear = (projectId: number) => Promise<boolean>;

interface ProjectClearItem {
  id: string;
  labelKey: LanguageKey;
  clear: ProjectClear;
}

const VIEW_PROJECT_MODULES: ProjectModuleId[] = [
  'lookbook',
  'scripting',
  'audiobook',
  'storybook',
  'exporter',
];

const LANGUAGE_NAMES: Record<Language, string> = {
  vi: 'Tiếng Việt',
  en: 'English',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-titlebar',
  host: { class: 'contents' },
  imports: [Button, Icon, CoreModule],
  templateUrl: './titlebar.html',
})
export class Titlebar {
  private readonly languageService = inject(LanguageService);
  private readonly themes = inject(ThemeService);
  private readonly workspaceStore = inject(WorkspaceStoreService);
  private readonly workspaceSwitch = inject(WorkspaceDialogsService);
  private readonly settings = inject(SettingsService);
  private readonly tabs = inject(TabsService);
  private readonly projects = inject(ProjectContextService);
  private readonly catalog = inject(ProjectCatalogService);
  private readonly novels = inject(NovelContextService);
  private readonly novelConfirm = inject(NovelConfirmService);
  private readonly projectConfirm = inject(ProjectConfirmService);
  private readonly scriptingDialogs = inject(ScriptingDialogsService);
  private readonly lookbookDialogs = inject(LookbookDialogsService);
  private readonly audiobookDialogs = inject(AudiobookDialogsService);
  private readonly storybookDialogs = inject(StorybookDialogsService);
  private readonly exporterDialogs = inject(ExporterDialogsService);

  readonly projectClearItems: ProjectClearItem[] = [
    {
      id: 'delete-lookbook',
      labelKey: 'main.menu.editMenu.deleteLookbook',
      clear: this.projectConfirm.deleteLookbook.bind(this.projectConfirm),
    },
    {
      id: 'delete-scripting',
      labelKey: 'main.menu.editMenu.deleteScripting',
      clear: this.projectConfirm.deleteScripting.bind(this.projectConfirm),
    },
    {
      id: 'delete-audiobook',
      labelKey: 'main.menu.editMenu.deleteAudiobook',
      clear: this.projectConfirm.deleteAudiobook.bind(this.projectConfirm),
    },
    {
      id: 'delete-storybook',
      labelKey: 'main.menu.editMenu.deleteStorybook',
      clear: this.projectConfirm.deleteStorybook.bind(this.projectConfirm),
    },
    {
      id: 'cleanup-exporter',
      labelKey: 'main.menu.editMenu.cleanupExporter',
      clear: this.projectConfirm.cleanupExporter.bind(this.projectConfirm),
    },
  ];
  readonly layout = inject(LayoutService);
  readonly openMenu = signal<TitlebarMenu | null>(null);
  readonly activeProject = computed(this.findActiveProject.bind(this));
  readonly activeNovel = computed(this.findActiveNovel.bind(this));
  readonly projectModuleItems = computed(this.buildProjectModuleItems.bind(this));
  readonly scriptingBlockedKey = computed(this.moduleBlockedKey.bind(this, 'scripting'));
  readonly lookbookBlockedKey = computed(this.moduleBlockedKey.bind(this, 'lookbook'));
  readonly audiobookBlockedKey = computed(this.moduleBlockedKey.bind(this, 'audiobook'));
  readonly storybookBlockedKey = computed(this.moduleBlockedKey.bind(this, 'storybook'));
  readonly exporterBlockedKey = computed(this.moduleBlockedKey.bind(this, 'exporter'));
  readonly languageName = computed(this.currentLanguageName.bind(this));
  readonly themeIcon = computed(this.currentThemeIcon.bind(this));

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  closeMenus(): void {
    this.openMenu.set(null);
  }

  toggleMenu(menu: TitlebarMenu, event: Event): void {
    event.stopPropagation();
    this.openMenu.set(this.openMenu() === menu ? null : menu);
  }

  openNewWindow(): void {
    this.closeMenus();
    void this.workspaceStore.openNewWindow();
  }

  openNovelManagement(): void {
    this.closeMenus();
    this.tabs.openNovels();
  }

  openNovelTool(kind: NovelToolKind): void {
    const novel = this.activeNovel();
    if (!novel) {
      return;
    }
    this.closeMenus();
    this.tabs.openNovelTool(kind, novel.id, displayName(novel));
  }

  openProjectModule(moduleId: ProjectModuleId): void {
    const project = this.activeProject();
    if (project) {
      this.closeMenus();
      this.tabs.openModule(project.id, project.name, moduleId);
    }
  }

  clearDictionary(): void {
    const novel = this.activeNovel();
    if (novel) {
      this.closeMenus();
      void this.novelConfirm.clearDictionary(novel.id);
    }
  }

  clearTranslation(): void {
    const novel = this.activeNovel();
    if (novel) {
      this.closeMenus();
      void this.novelConfirm.clearTranslation(novel.id);
    }
  }

  clearKnowledge(): void {
    const novel = this.activeNovel();
    if (novel) {
      this.closeMenus();
      void this.novelConfirm.clearKnowledge(novel.id);
    }
  }

  runProjectClear(clear: ProjectClear): void {
    const project = this.activeProject();
    if (project) {
      this.closeMenus();
      void clear(project.id);
    }
  }

  openScriptWrite(): void {
    const project = this.activeProject();
    if (project && this.scriptingBlockedKey() === null) {
      this.closeMenus();
      this.scriptingDialogs.openWrite(project.id);
    }
  }

  openLookbookDescribe(): void {
    const project = this.activeProject();
    if (project && this.lookbookBlockedKey() === null) {
      this.closeMenus();
      this.lookbookDialogs.openDescribe(project.id);
    }
  }

  openLookbookVisual(): void {
    const project = this.activeProject();
    if (project && this.lookbookBlockedKey() === null) {
      this.closeMenus();
      this.lookbookDialogs.openVisual(project.id);
    }
  }

  openStorybookBeats(): void {
    const project = this.activeProject();
    if (project && this.storybookBlockedKey() === null) {
      this.closeMenus();
      this.storybookDialogs.openBeats(project.id);
    }
  }

  openStorybookImages(): void {
    const project = this.activeProject();
    if (project && this.storybookBlockedKey() === null) {
      this.closeMenus();
      this.storybookDialogs.openImages(project.id);
    }
  }

  openAudioGenerate(): void {
    const project = this.activeProject();
    if (project && this.audiobookBlockedKey() === null) {
      this.closeMenus();
      void this.audiobookDialogs.openGenerate(project.id);
    }
  }

  openAudioSpectrum(): void {
    const project = this.activeProject();
    if (project && this.exporterBlockedKey() === null) {
      this.closeMenus();
      this.exporterDialogs.openSpectrum(project.id);
    }
  }

  openSwitchDialog(): void {
    this.closeMenus();
    this.workspaceSwitch.openSwitchDialog();
  }

  toggleTheme(): void {
    this.settings.setTheme(this.themes.theme() === 'dark' ? 'light' : 'dark');
  }

  toggleLanguage(): void {
    this.settings.setLanguage(this.languageService.language() === 'vi' ? 'en' : 'vi');
  }

  private findActiveProject(): ProjectSummary | null {
    const projectId = this.tabs.active().projectId;
    return projectId ? (this.projects.projectById(projectId) ?? null) : null;
  }

  private buildProjectModuleItems(): ProjectModuleItem[] {
    return VIEW_PROJECT_MODULES.map(this.projectModuleItem.bind(this));
  }

  private projectModuleItem(moduleId: ProjectModuleId): ProjectModuleItem {
    const module = projectModule(this.catalog.catalog(), moduleId);
    return { module, blockedKey: this.moduleBlockedKey(moduleId) };
  }

  private moduleBlockedKey(moduleId: ProjectModuleId): LanguageKey | null {
    const project = this.activeProject();
    if (!project) {
      return 'main.menu.projectMenu.none';
    }
    return isModuleEnabled(project, moduleId) ? null : 'main.menu.projectMenu.noModule';
  }

  private findActiveNovel(): NovelSummary | null {
    const novelId = this.tabs.active().novelId;
    return novelId ? (this.novels.novelById(novelId) ?? null) : null;
  }

  private currentLanguageName(): string {
    return LANGUAGE_NAMES[this.languageService.language()];
  }

  private currentThemeIcon(): string {
    return this.themes.theme() === 'dark' ? 'sun' : 'moon';
  }
}
