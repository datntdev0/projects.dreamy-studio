import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { TabsService } from '@layout/tabs.service';
import { ProjectPatch, ProjectSummary } from '@services/models/project.models';
import { toProjectError } from '@services/models/project.models';
import { PromptContextService } from '@services/prompt-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { ProjectConfirmService } from '../project.confirm.service';
import { ProjectLabels } from '../project.labels';
import { ProjectField, ProjectModuleRow } from '../project.models';
import { artStyleOptions } from '../project.rules';
import { moduleBadgeClass, moduleStateKey, projectCode } from '../project.rules';
import { projectFieldPatch } from '../project.rules';
import { ProjectService } from '../project.service';

type EditableElement = HTMLInputElement | HTMLTextAreaElement;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-project-management-inspector',
  imports: [Icon, Picker, CoreModule],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'project-management-inspector' },
})
export class ProjectManagementInspector {
  private readonly tabs = inject(TabsService);
  readonly projects = inject(ProjectService);
  readonly labels = inject(ProjectLabels);
  private readonly confirms = inject(ProjectConfirmService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly prompts = inject(PromptContextService);
  readonly projectId = input.required<number>();
  readonly showOpen = input(false);
  readonly duplicating = signal(false);
  readonly project = computed(this.buildProject.bind(this));
  readonly modules = computed(this.buildModules.bind(this));
  readonly usesArtStyle = computed(this.buildUsesArtStyle.bind(this));
  readonly artStyleOptions = computed(this.buildArtStyleOptions.bind(this));

  constructor() {
    effect(this.syncModules.bind(this));
    effect(this.syncStyles.bind(this));
  }

  code(project: ProjectSummary): string {
    return projectCode(project.id);
  }

  async open(project: ProjectSummary): Promise<void> {
    const opened = await this.projects.open(project.id);
    this.tabs.openProject(opened.id, opened.name, this.labels.iconOf(opened.template));
  }

  archive(project: ProjectSummary): Promise<void> {
    return this.confirms.toggleArchived(project);
  }

  async duplicate(project: ProjectSummary): Promise<void> {
    this.duplicating.set(true);
    try {
      await this.confirms.duplicateProject(project);
    } finally {
      this.duplicating.set(false);
    }
  }

  remove(project: ProjectSummary): void {
    this.confirms.deleteProjects([project.id]);
  }

  fixedNote(project: ProjectSummary): string {
    const template = this.languageService.translate(this.labels.templateKey(project.template));
    return this.languageService.translate('project.view.modulesFixed', { template });
  }

  step(index: number): string {
    return String(index + 1).padStart(2, '0');
  }

  stageKey(row: ProjectModuleRow): LanguageKey {
    return `project.module.stage.${row.module.stage}`;
  }

  stateKey(row: ProjectModuleRow): LanguageKey {
    return moduleStateKey(row.state.state);
  }

  badgeClass(row: ProjectModuleRow): string {
    return moduleBadgeClass(row.state.state);
  }

  async onField(project: ProjectSummary, field: ProjectField, event: Event): Promise<void> {
    const element = event.target as EditableElement;
    const patch = projectFieldPatch(field, element.value);
    if (patch === null) {
      element.value = project[field];
      this.toasts.show(this.languageService.translate('project.error.empty'), 'warning');
      return;
    }
    if (patch[field] === project[field]) {
      element.value = project[field];
      return;
    }
    await this.save(project, field, patch, element);
  }

  async onArtStyle(project: ProjectSummary, artStyle: string): Promise<void> {
    if (artStyle === project.artStyle) {
      return;
    }
    try {
      await this.projects.update(project.id, { artStyle });
    } catch (cause) {
      this.fail(cause);
    }
  }

  private async save(
    project: ProjectSummary,
    field: ProjectField,
    patch: ProjectPatch,
    element: EditableElement,
  ): Promise<void> {
    try {
      const updated = await this.projects.update(project.id, patch);
      this.tabs.renameProject(updated.id, updated.name);
    } catch (cause) {
      element.value = project[field];
      this.fail(cause);
    }
  }

  private fail(cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
  }

  private syncModules(): void {
    void this.projects.ensureModules(this.projectId());
  }

  private syncStyles(): void {
    void this.prompts.ensureLoaded();
  }

  private buildUsesArtStyle(): boolean {
    const project = this.project();
    return project !== undefined && this.projects.usesArtStyle(project.template);
  }

  private buildArtStyleOptions(): PickerOption[] {
    return artStyleOptions(this.prompts.styles());
  }

  private buildModules(): ProjectModuleRow[] {
    const project = this.project();
    return project ? this.projects.moduleRowsOf(project) : [];
  }

  private buildProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.projectId());
  }
}
