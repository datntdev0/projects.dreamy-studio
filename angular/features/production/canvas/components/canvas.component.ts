import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { Icon } from '@components/icon';
import { projectModule, templateKey } from '@features/project/project.rules';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { CanvasResourceService } from '../canvas.resources.service';
import { CanvasService } from '../canvas.service';
import { CanvasActions } from './canvas.actions';
import { CanvasSurface } from './canvas.surface';
import { CanvasMenu } from './menu.component';
import { CanvasToolbar } from './toolbar.component';
import { CanvasViewport } from './viewport.component';

const TYPING_TARGETS = 'input, textarea, select';
const BUTTON_TARGETS = 'button, a';

function isWithin(target: EventTarget | null, selector: string): boolean {
  return target instanceof Element && !!target.closest(selector);
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas',
  host: { class: 'contents' },
  imports: [Icon, CoreModule, CanvasToolbar, CanvasViewport, CanvasMenu],
  providers: [CanvasSurface, CanvasActions],
  templateUrl: './canvas.component.html',
})
export class Canvas {
  protected readonly surface = inject(CanvasSurface);
  protected readonly actions = inject(CanvasActions);
  private readonly service = inject(CanvasService);
  private readonly projects = inject(ProjectContextService);
  private readonly resources = inject(CanvasResourceService);

  readonly projectId = input.required<number>();
  readonly project = computed(this.findProject.bind(this));
  readonly templateKey = templateKey;
  readonly moduleLabel = projectModule('canvas').labelKey;

  constructor() {
    this.surface.attach(this.projectId);
    effect(this.ensureData.bind(this));
  }

  onKeyDown(event: KeyboardEvent): void {
    const typing = isWithin(event.target, TYPING_TARGETS);
    const modifier = event.ctrlKey || event.metaKey;
    if (event.key === 'Escape') {
      this.dismiss(typing);
    } else if (modifier && event.key === 'Enter') {
      this.fire(event, this.actions.run.bind(this.actions));
    } else if (modifier && event.key.toLowerCase() === 's') {
      this.fire(event, this.actions.save.bind(this.actions));
    } else if (!typing) {
      this.editorKey(event, modifier);
    }
  }

  onKeyUp(event: KeyboardEvent): void {
    if (event.code === 'Space') {
      this.surface.space.set(false);
    }
  }

  private editorKey(event: KeyboardEvent, modifier: boolean): void {
    if (event.code === 'Space') {
      if (!isWithin(event.target, BUTTON_TARGETS)) {
        this.fire(event, this.surface.space.set.bind(this.surface.space, true));
      }
      return;
    }
    const command = this.commandFor(event, modifier);
    if (command) {
      this.fire(event, command);
    }
  }

  private commandFor(event: KeyboardEvent, modifier: boolean): (() => void) | null {
    const actions = this.actions;
    const key = event.key.toLowerCase();
    if (event.key === 'Delete' || event.key === 'Backspace') {
      return actions.deleteSelection.bind(actions);
    }
    if (modifier) {
      return event.shiftKey ? null : this.modifierCommand(key);
    }
    if (event.altKey && key === 'c') {
      return actions.toggleCollapseSelection.bind(actions);
    }
    return key === 'f' || key === '.' ? this.fitCommand() : null;
  }

  private modifierCommand(key: string): (() => void) | null {
    const actions = this.actions;
    const commands: Record<string, () => void> = {
      a: actions.selectAll.bind(actions),
      c: actions.copySelection.bind(actions),
      v: actions.pasteAtPointer.bind(actions),
      d: actions.duplicateSelection.bind(actions),
      m: actions.toggleEnabled.bind(actions),
    };
    return commands[key] ?? null;
  }

  private fitCommand(): () => void {
    return this.actions.fit.bind(this.actions, this.surface.selectionIds().length > 0);
  }

  private fire(event: KeyboardEvent, command: () => void): void {
    event.preventDefault();
    command();
  }

  private dismiss(typing: boolean): void {
    this.actions.dismissOverlays();
    if (!typing) {
      this.actions.clearSelection();
    }
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => {
      void this.projects.ensureLoaded();
      void this.service.ensureLoaded(projectId);
      void this.resources.ensureLoaded(projectId);
    });
  }
}
