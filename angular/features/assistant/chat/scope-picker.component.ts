import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Picker, PickerOption } from '@components/picker';
import { projectModules } from '@features/project/project.rules';
import { displayName, NovelSummary } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { formatCount } from '@shared/utils/format';

import { NOVEL_SCOPES, scopeNovels, scopeProjects } from '../assistant.rules';
import { AssistantService } from '../assistant.service';

const ALL_VALUE = 'all';
const WORKSPACE_VALUE = 'workspace';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-chat-scope-picker',
  imports: [Picker, CoreModule],
  templateUrl: './scope-picker.component.html',
  host: { 'data-testid': 'assistant-chat-scope-picker', class: 'flex min-w-0' },
})
export class AssistantChatScopePicker {
  private readonly assistant = inject(AssistantService);
  private readonly novels = inject(NovelContextService);
  private readonly projects = inject(ProjectContextService);

  private readonly languageService = inject(LanguageService);
  readonly label = input('');
  readonly value = input(WORKSPACE_VALUE);
  readonly withAll = input(false);
  readonly block = input(false);
  readonly align = input<'start' | 'end'>('start');
  readonly valueChange = output<string>();
  readonly searchable = NOVEL_SCOPES;
  readonly options = computed(this.buildOptions.bind(this));

  private buildOptions(): PickerOption[] {
    const options: PickerOption[] = [];
    if (this.withAll()) {
      options.push({
        value: ALL_VALUE,
        label: this.languageService.translate('assistant.history.filter.all'),
        icon: 'list',
      });
    }
    options.push(this.workspaceOption());
    if (!NOVEL_SCOPES) {
      return options;
    }
    const context = this.assistant.contextScope();
    for (const novel of scopeNovels(this.novels.novels(), '', context.novelId)) {
      options.push(this.novelOption(novel));
    }
    for (const project of scopeProjects(this.projects.projects(), '', context.projectId)) {
      options.push(this.projectOption(project));
    }
    return options;
  }

  private workspaceOption(): PickerOption {
    return {
      value: WORKSPACE_VALUE,
      label: this.languageService.translate('assistant.scope.workspace'),
      icon: 'globe',
      meta: this.languageService.translate('common.countNovels', {
        count: this.novels.novels().length,
      }),
    };
  }

  private novelOption(novel: NovelSummary): PickerOption {
    return {
      value: `novel-${novel.id}`,
      label: displayName(novel),
      group: this.languageService.translate('assistant.scope.novels'),
      icon: 'book',
      meta: this.languageService.translate('common.countChapters', {
        count: formatCount(novel.chapterCount),
      }),
      keywords: novel.title,
    };
  }

  private projectOption(project: ProjectSummary): PickerOption {
    return {
      value: `project-${project.id}`,
      label: project.name,
      group: this.languageService.translate('common.projects'),
      icon: 'folder',
      meta: this.languageService.translate('assistant.scope.projectShort', {
        count: projectModules(project.template).length,
      }),
    };
  }
}
