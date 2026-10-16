import { ChangeDetectionStrategy, Component, computed, effect, ElementRef } from '@angular/core';
import { inject, signal, untracked, viewChild } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { TabsService } from '@layout/tabs.service';
import { targetsOf, translatedCount } from '@services/models/novel.models';
import { NovelSummary } from '@services/models/novel.models';
import { ProjectInput, ProjectTemplateId } from '@services/models/project.models';
import { toProjectError } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { ProjectCatalogService } from '@services/project-catalog.service';
import { PromptContextService } from '@services/prompt-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';

import { ProjectDialogsService } from '../project.dialogs.service';
import { ProjectTemplate, ProjectTextVersion } from '../project.models';
import { catalogTemplates, defaultTemplate, isTemplateEnabled } from '../project.rules';
import { artStyleOptions, templateRequiresNovel, templateUsesArtStyle } from '../project.rules';
import { templateUsesNovel } from '../project.rules';
import { validateProjectName } from '../project.rules';
import { ProjectService } from '../project.service';

interface CreateForm {
  name: string;
  template: ProjectTemplateId;
  novelId: number | null;
  version: ProjectTextVersion;
  artStyle: string;
}

const EMPTY_FORM: Omit<CreateForm, 'template'> = {
  name: '',
  novelId: null,
  version: 'original',
  artStyle: '',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-project-create-dialog',
  imports: [Button, Icon, Picker, CoreModule],
  templateUrl: './create.dialog.html',
  host: { 'data-testid': 'project-create-dialog' },
})
export class ProjectCreateDialog {
  private readonly projects = inject(ProjectService);
  private readonly catalog = inject(ProjectCatalogService);
  readonly novels = inject(NovelContextService);
  private readonly translations = inject(NovelContextService).translation;
  private readonly prompts = inject(PromptContextService);
  private readonly dialogs = inject(ProjectDialogsService);
  private readonly tabs = inject(TabsService);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  readonly open = this.dialogs.createOpen;
  readonly form = signal<CreateForm>({ ...EMPTY_FORM, template: this.fallbackTemplate() });
  readonly busy = signal(false);
  readonly nameError = signal<LanguageKey | null>(null);
  readonly novelError = signal<LanguageKey | null>(null);
  readonly formError = signal('');
  readonly templates = computed(this.buildTemplates.bind(this));
  readonly selectedNovel = computed(this.buildSelectedNovel.bind(this));
  readonly versions = computed(this.buildVersions.bind(this));
  readonly versionOptions = computed(this.buildVersionOptions.bind(this));
  readonly novelOptions = computed(this.buildNovelOptions.bind(this));
  readonly requiresNovel = computed(this.buildRequiresNovel.bind(this));
  readonly usesNovel = computed(this.buildUsesNovel.bind(this));
  readonly usesArtStyle = computed(this.buildUsesArtStyle.bind(this));
  readonly artStyleOptions = computed(this.buildArtStyleOptions.bind(this));
  readonly artStyleValue = computed(this.buildArtStyleValue.bind(this));

  constructor() {
    effect(this.syncOpen.bind(this));
    effect(this.focusName.bind(this));
    effect(this.loadNovels.bind(this));
    effect(this.loadTranslations.bind(this));
    effect(this.loadStyles.bind(this));
  }

  versionLabel(version: ProjectTextVersion): string {
    if (version === 'original') {
      return this.languageService.translate('common.original');
    }
    return `${this.languageService.translate('common.translation')} ${version}`;
  }

  onVersion(value: string): void {
    const version = value as ProjectTextVersion;
    this.form.set({ ...this.form(), version });
  }

  close(): void {
    this.dialogs.closeCreate();
  }

  onName(event: Event): void {
    const name = fieldValue(event);
    this.form.set({ ...this.form(), name });
    this.validateName();
    this.formError.set('');
  }

  onTemplate(template: ProjectTemplateId): void {
    if (isTemplateEnabled(this.catalog.catalog(), template)) {
      const keepsNovel = templateUsesNovel(this.catalog.catalog(), template);
      const source = keepsNovel ? {} : { novelId: null, version: 'original' as const };
      this.form.set({ ...this.form(), ...source, template });
      this.novelError.set(null);
    }
  }

  onArtStyle(artStyle: string): void {
    this.form.set({ ...this.form(), artStyle });
  }

  onNovel(value: string): void {
    const novelId = value ? Number(value) : null;
    this.form.set({ ...this.form(), novelId, version: 'original' });
    this.novelError.set(null);
    this.formError.set('');
  }

  async submit(): Promise<void> {
    if (this.busy()) {
      return;
    }
    const value = this.form();
    const validName = this.validateName();
    const validNovel = this.validateNovel();
    if (!validName || !validNovel) {
      return;
    }
    this.busy.set(true);
    this.formError.set('');
    try {
      const input = this.toInput(value);
      const created = await this.projects.create(input);
      this.tabs.openProjects();
      this.projects.selectOnly(created.id);
      this.close();
      this.toasts.show(
        this.languageService.translate('project.create.toast', { name: created.name }),
      );
    } catch (cause) {
      this.applyBackendError(cause);
    } finally {
      this.busy.set(false);
    }
  }

  private validateName(): boolean {
    const error = validateProjectName(this.form().name);
    this.nameError.set(error ? 'project.error.empty' : null);
    return error === null;
  }

  private validateNovel(): boolean {
    const missing = this.requiresNovel() && !this.selectedNovel();
    this.novelError.set(missing ? 'project.create.novelRequired' : null);
    return !missing;
  }

  private buildTemplates(): ProjectTemplate[] {
    return catalogTemplates(this.catalog.catalog());
  }

  private fallbackTemplate(): ProjectTemplateId {
    return defaultTemplate(this.catalog.catalog());
  }

  private buildRequiresNovel(): boolean {
    return templateRequiresNovel(this.catalog.catalog(), this.form().template);
  }

  private buildUsesNovel(): boolean {
    return templateUsesNovel(this.catalog.catalog(), this.form().template);
  }

  private buildUsesArtStyle(): boolean {
    return templateUsesArtStyle(this.catalog.catalog(), this.form().template);
  }

  private buildArtStyleOptions(): PickerOption[] {
    return artStyleOptions(this.prompts.styles());
  }

  private buildArtStyleValue(): string {
    return this.form().artStyle || this.prompts.defaultStyleId();
  }

  private toInput(form: CreateForm): ProjectInput {
    const novel =
      form.novelId === null || !this.usesNovel() ? undefined : this.novels.novelById(form.novelId);
    return {
      name: form.name.trim(),
      template: form.template,
      description: '',
      artStyle: form.artStyle || this.prompts.defaultStyleId(),
      novelId: novel?.id ?? null,
      srcKind: novel ? (form.version === 'original' ? 'original' : 'translation') : null,
      srcLang: novel && form.version !== 'original' ? form.version : null,
    };
  }

  private buildVersionOptions(): PickerOption[] {
    return this.versions().map(this.versionOption.bind(this));
  }

  private versionOption(version: ProjectTextVersion): PickerOption {
    return { value: version, label: this.versionLabel(version) };
  }

  private buildNovelOptions(): PickerOption[] {
    const novels = this.novels.novels().map(this.novelOption.bind(this));
    if (this.requiresNovel()) {
      return novels;
    }
    const none = this.languageService.translate('project.source.none');
    return [{ value: '', label: none }, ...novels];
  }

  private novelOption(novel: NovelSummary): PickerOption {
    return { value: String(novel.id), label: novel.name.trim() || novel.title };
  }

  private buildVersions(): ProjectTextVersion[] {
    const novel = this.selectedNovel();
    if (!novel) {
      return [];
    }
    const translated = targetsOf(novel.lang).filter(
      (target) => translatedCount(this.translations.of(novel.id, target)) > 0,
    );
    return ['original', ...translated];
  }

  private loadTranslations(): void {
    const novel = this.selectedNovel();
    if (novel) {
      untracked(this.ensureTranslations.bind(this, novel));
    }
  }

  private ensureTranslations(novel: NovelSummary): void {
    for (const target of targetsOf(novel.lang)) {
      void this.translations.ensure(novel.id, target).catch(this.ignore);
    }
  }

  private ignore(): void {
    return;
  }

  private buildSelectedNovel() {
    const id = this.form().novelId;
    return id === null ? undefined : this.novels.novelById(id);
  }

  private applyBackendError(cause: unknown): void {
    const code = toProjectError(cause).code;
    if (code === 'novel_not_found') {
      this.formError.set(this.languageService.translate('project.create.novelMissing'));
      return;
    }
    const error = toProjectError(cause);
    this.formError.set(
      this.languageService.translate('common.errorGeneric', { detail: error.detail }),
    );
  }

  private syncOpen(): void {
    if (this.open()) {
      untracked(this.resetForm.bind(this));
    }
  }

  private resetForm(): void {
    const requested = this.dialogs.createTemplate();
    const enabled = requested && isTemplateEnabled(this.catalog.catalog(), requested);
    const template = enabled ? requested : this.fallbackTemplate();
    this.form.set({ ...EMPTY_FORM, template });
    this.nameError.set(null);
    this.novelError.set(null);
    this.formError.set('');
    this.busy.set(false);
  }

  private focusName(): void {
    const input = this.nameInput();
    if (input && this.open()) {
      setTimeout(this.focusElement.bind(this, input.nativeElement));
    }
  }

  private focusElement(element: HTMLElement): void {
    element.focus();
  }

  private loadStyles(): void {
    if (this.open()) {
      void this.prompts.ensureLoaded();
    }
  }

  private loadNovels(): void {
    if (this.open()) {
      void this.novels.ensureLoaded();
    }
  }
}
