import { afterNextRender, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { effect, ElementRef, inject, Injector, input, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { ProjectLabels } from '@features/project/project.labels';
import { projectModule } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary } from '@services/models/project.models';
import { BlockType, ViewFocus } from '@services/models/scripting.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { guardPageMargin, placeCaret } from '../scripting.caret';
import { ScriptingDialogsService } from '../scripting.dialogs.service';
import { ScriptingLabels } from '../scripting.labels';
import { ScriptContext, ScriptPresetDef } from '../scripting.models';
import { BLOCK_TYPES, presetDef } from '../scripting.rules';
import { ScriptingService } from '../scripting.service';
import { ScriptingEditorBanners } from './banners.component';
import { ScriptingEditorBody } from './body.component';
import { ScriptingEditorMenu } from './menu.component';
import { ScriptingEditorPresets } from './presets.component';
import { ScriptingEditorRail } from './rail.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-panel',
  host: { 'data-testid': 'scripting-editor-panel', class: 'contents' },
  imports: [
    Icon,
    Picker,
    CoreModule,
    ScriptingEditorRail,
    ScriptingEditorBanners,
    ScriptingEditorBody,
    ScriptingEditorPresets,
    ScriptingEditorMenu,
  ],
  templateUrl: './container.panel.html',
})
export class ScriptingEditorPanel {
  private readonly scripting = inject(ScriptingService);
  private readonly projects = inject(ProjectContextService);
  private readonly projectLabels = inject(ProjectLabels);
  private readonly tabs = inject(TabsService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly dialogs = inject(ScriptingDialogsService);
  private readonly languageService = inject(LanguageService);
  private readonly labels = inject(ScriptingLabels);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly project = computed(this.findProject.bind(this));
  readonly preset = computed(this.findPreset.bind(this));
  readonly unitLower = computed(this.buildUnitLower.bind(this));
  readonly addOptions = computed(this.buildAddOptions.bind(this));
  readonly moduleLabel = projectModule('scripting').labelKey;

  constructor() {
    effect(this.ensureData.bind(this));
    effect(this.watchFocus.bind(this));
  }

  back(): void {
    const project = this.project();
    if (project) {
      this.projects.selectOnly(project.id);
      this.tabs.openProject(project.id, project.name, this.projectLabels.iconOf(project.template));
    }
  }

  reset(): void {
    this.dialogs.openReset(this.projectId());
  }

  guardMarginPress(event: MouseEvent): void {
    guardPageMargin(event);
  }

  addBlock(value: string): void {
    this.scripting.addBlock(this.projectId(), value as BlockType);
  }

  private buildAddOptions(): PickerOption[] {
    return (this.ctx()?.config.types ?? []).map(this.addOption.bind(this));
  }

  private addOption(type: BlockType): PickerOption {
    const definition = BLOCK_TYPES[type];
    const label = this.languageService.translate(definition.labelKey);
    return { value: type, label, icon: definition.icon };
  }

  private buildUnitLower(): string {
    const ctx = this.ctx();
    return ctx ? this.labels.unitLower(ctx.config) : '';
  }

  private buildContext(): ScriptContext | null {
    return this.scripting.contextOf(this.projectId());
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.projectId());
  }

  private findPreset(): ScriptPresetDef | null {
    const ctx = this.ctx();
    return ctx && !ctx.choose ? presetDef(ctx.config.preset) : null;
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(this.loadData.bind(this, projectId));
  }

  private loadData(projectId: number): void {
    void this.projects.ensureLoaded();
    void this.scripting.ensureLoaded(projectId);
  }

  private watchFocus(): void {
    const view = this.ctx()?.view;
    if (view && (view.focus || view.goto)) {
      untracked(this.scheduleFocus.bind(this));
    }
  }

  private scheduleFocus(): void {
    const pending = this.scripting.consumeFocus(this.projectId());
    afterNextRender(this.applyFocus.bind(this, pending), { injector: this.injector });
  }

  private applyFocus(pending: ViewFocus): void {
    const root = this.host.nativeElement;
    const id = pending.focus ?? pending.goto;
    if (id) {
      this.focusBlock(root, id, pending.goto !== null);
    }
  }

  private focusBlock(root: HTMLElement, id: string, center: boolean): void {
    const row = root.querySelector<HTMLElement>(`.sc-blk[data-id="${id}"]`);
    if (!row) {
      return;
    }
    const text = row.querySelector<HTMLElement>('.sc-t');
    if (text?.getAttribute('contenteditable')) {
      placeCaret(text);
    } else {
      row.querySelector<HTMLElement>('.sc-loc, input')?.focus();
    }
    row.scrollIntoView({ block: center ? 'center' : 'nearest' });
  }
}
