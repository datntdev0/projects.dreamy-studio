// prettier-ignore
import { ChangeDetectionStrategy, Component, computed, HostListener, inject, signal } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CharacterDialogsService } from '@features/character/character.dialogs.service';
import { CharacterService } from '@features/character/character.service';
import { NovelSummary } from '@features/novel/novel.models';
import { displayName } from '@features/novel/novel.rules';
import { NovelService } from '@features/novel/novel.service';
import { ProjectSummary } from '@features/project/project.models';
import { ProjectService } from '@features/project/project.service';
import { SettingsService } from '@features/settings/settings.service';
import { WorkspaceService } from '@features/workspace/workspace.service';
import { CoreModule } from '@shared/core.module';
import { Language } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ThemeService } from '@shared/theme/theme.service';

import { LayoutService } from '../layout.service';
import { TabsService } from '../tabs.service';

const LANGUAGE_NAMES: Record<Language, string> = {
  vi: 'Tiếng Việt',
  en: 'English',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-titlebar',
  imports: [Button, Icon, CoreModule],
  templateUrl: './titlebar.html',
})
export class Titlebar {
  private readonly languageService = inject(LanguageService);
  private readonly themes = inject(ThemeService);
  private readonly workspaceService = inject(WorkspaceService);
  private readonly settings = inject(SettingsService);
  private readonly tabs = inject(TabsService);
  private readonly projects = inject(ProjectService);
  private readonly novels = inject(NovelService);
  private readonly characters = inject(CharacterService);
  private readonly characterDialogs = inject(CharacterDialogsService);

  readonly layout = inject(LayoutService);
  readonly workspace = this.workspaceService.current;
  readonly viewOpen = signal(false);
  readonly projectOpen = signal(false);
  readonly activeProject = computed(this.findActiveProject.bind(this));
  readonly activeNovel = computed(this.findActiveNovel.bind(this));
  readonly canImport = computed(this.buildCanImport.bind(this));
  readonly hasCharacters = computed(this.buildHasCharacters.bind(this));
  readonly languageName = computed(this.currentLanguageName.bind(this));
  readonly themeIcon = computed(this.currentThemeIcon.bind(this));

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  closeMenus(): void {
    this.viewOpen.set(false);
    this.projectOpen.set(false);
  }

  toggleViewMenu(event: Event): void {
    event.stopPropagation();
    this.projectOpen.set(false);
    this.viewOpen.set(!this.viewOpen());
  }

  toggleProjectMenu(event: Event): void {
    event.stopPropagation();
    this.viewOpen.set(false);
    this.projectOpen.set(!this.projectOpen());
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

  openTranslation(): void {
    const novel = this.activeNovel();
    if (!novel) {
      return;
    }
    this.closeMenus();
    this.tabs.openNovelTool('translation', novel.id, displayName(novel));
  }

  openSwitchDialog(): void {
    this.workspaceService.openSwitchDialog();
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
