import { ChangeDetectionStrategy, Component, computed, HostListener, inject } from '@angular/core';
import { signal } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CharacterDialogsService } from '@features/character/character.dialogs.service';
import { CharacterService } from '@features/character/character.service';
import { NovelConfirmService } from '@features/novel/novel.confirm.service';
import { SettingsService } from '@features/settings/settings.service';
import { WorkspaceDialogsService } from '@features/workspace/workspace.dialogs.service';
import { displayName, NovelSummary } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { CoreModule } from '@shared/core.module';
import { Language } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ThemeService } from '@shared/theme/theme.service';

import { NovelToolKind } from '../layout.models';
import { LayoutService } from '../layout.service';
import { TabsService } from '../tabs.service';

type TitlebarMenu = 'file' | 'edit' | 'view' | 'project';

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
  private readonly novels = inject(NovelContextService);
  private readonly novelConfirm = inject(NovelConfirmService);
  private readonly characters = inject(CharacterService);
  private readonly characterDialogs = inject(CharacterDialogsService);

  readonly layout = inject(LayoutService);
  readonly openMenu = signal<TitlebarMenu | null>(null);
  readonly activeProject = computed(this.findActiveProject.bind(this));
  readonly activeNovel = computed(this.findActiveNovel.bind(this));
  readonly canImport = computed(this.buildCanImport.bind(this));
  readonly hasCharacters = computed(this.buildHasCharacters.bind(this));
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

  async importCharacters(projectId: number): Promise<void> {
    this.closeMenus();
    await this.characters.ensureLoaded(projectId);
    this.characterDialogs.openImport(projectId);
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

  async openGeneratePrompt(projectId: number): Promise<void> {
    this.closeMenus();
    await this.characters.ensureLoaded(projectId);
    const ctx = this.characters.contextOf(projectId);
    const refs =
      ctx?.character && ctx.outfit
        ? [{ characterId: ctx.character.id, outfitId: ctx.outfit.id }]
        : [];
    this.characterDialogs.openTemplate(projectId, refs);
  }

  private buildHasCharacters(): boolean {
    const project = this.activeProject();
    return project !== null && project.modules.includes('character');
  }

  private findActiveProject(): ProjectSummary | null {
    const projectId = this.tabs.active().projectId;
    return projectId ? (this.projects.projectById(projectId) ?? null) : null;
  }

  private findActiveNovel(): NovelSummary | null {
    const novelId = this.tabs.active().novelId;
    return novelId ? (this.novels.novelById(novelId) ?? null) : null;
  }

  private buildCanImport(): boolean {
    const project = this.activeProject();
    return project !== null && project.novelId !== null && project.modules.includes('character');
  }

  private currentLanguageName(): string {
    return LANGUAGE_NAMES[this.languageService.language()];
  }

  private currentThemeIcon(): string {
    return this.themes.theme() === 'dark' ? 'sun' : 'moon';
  }
}
