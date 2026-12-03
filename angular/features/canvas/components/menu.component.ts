import { afterRenderEffect, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { ElementRef, HostListener, inject, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';

import { CanvasNode } from '../canvas.models';
import { CanvasService } from '../canvas.service';
import { CanvasActions } from './canvas.actions';
import { CanvasSurface, MenuRequest } from './canvas.surface';

interface MenuRow {
  kind: 'row';
  icon: string;
  key: LanguageKey;
  params: LanguageParams | null;
  kbd: string | null;
  kbdKey: LanguageKey | null;
  danger: boolean;
  disabled: boolean;
  run: () => void;
}

interface MenuDivider {
  kind: 'divider';
}

type MenuEntry = MenuRow | MenuDivider;

interface RowOptions {
  kbd?: string;
  kbdKey?: LanguageKey;
  danger?: boolean;
  disabled?: boolean;
  params?: LanguageParams;
}

const DIVIDER: MenuDivider = { kind: 'divider' };
const VIEWPORT_MARGIN = 8;

function row(icon: string, key: LanguageKey, run: () => void, options: RowOptions = {}): MenuRow {
  return {
    kind: 'row',
    icon,
    key,
    run,
    params: options.params ?? null,
    kbd: options.kbd ?? null,
    kbdKey: options.kbdKey ?? null,
    danger: options.danger ?? false,
    disabled: options.disabled ?? false,
  };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-menu',
  imports: [Icon, CoreModule],
  templateUrl: './menu.component.html',
})
export class CanvasMenu {
  protected readonly surface = inject(CanvasSurface);
  private readonly actions = inject(CanvasActions);
  private readonly service = inject(CanvasService);
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');

  readonly entries = computed(this.buildEntries.bind(this));

  constructor() {
    afterRenderEffect(this.fit.bind(this));
  }

  choose(entry: MenuRow): void {
    entry.run();
    this.surface.menu.set(null);
  }

  @HostListener('document:pointerdown', ['$event'])
  closeOnOutside(event: Event): void {
    const target = event.target;
    const inside = target instanceof Node && (this.menu()?.nativeElement.contains(target) ?? false);
    if (!inside) {
      this.surface.menu.set(null);
    }
  }

  @HostListener('document:keydown.escape')
  closeOnEscape(): void {
    this.surface.menu.set(null);
  }

  private buildEntries(): MenuEntry[] {
    const request = this.surface.menu();
    if (!request) {
      return [];
    }
    if (request.kind === 'node') {
      return this.nodeEntries(request);
    }
    return request.kind === 'group' ? this.groupEntries() : this.canvasEntries();
  }

  private nodeEntries(request: MenuRequest): MenuEntry[] {
    const actions = this.actions;
    const node = this.surface.nodeById(request.targetId ?? '');
    const count = this.surface.selectionIds().length;
    const many = count > 1;
    return [
      row('collapse', collapseKey(node), actions.toggleCollapseSelection.bind(actions), {
        kbd: 'Alt C',
      }),
      row(
        'eye-off',
        node?.enabled === false ? 'canvas.menu.enable' : 'canvas.menu.disable',
        actions.toggleEnabled.bind(actions),
        { kbd: 'Ctrl M' },
      ),
      DIVIDER,
      row(
        'layers',
        many ? 'canvas.menu.groupSelection' : 'canvas.menu.addToGroup',
        actions.groupSelection.bind(actions),
      ),
      row('copy', 'canvas.menu.duplicate', actions.duplicateSelection.bind(actions), {
        kbd: 'Ctrl D',
      }),
      row('copy', 'canvas.menu.copy', actions.copySelection.bind(actions), { kbd: 'Ctrl C' }),
      DIVIDER,
      row(
        'trash',
        many ? 'canvas.menu.deleteMany' : 'canvas.menu.delete',
        actions.deleteSelection.bind(actions),
        { kbd: 'Del', danger: true, params: { count } },
      ),
    ];
  }

  private groupEntries(): MenuEntry[] {
    const actions = this.actions;
    return [
      row('pen', 'canvas.menu.renameGroup', actions.renameMenuGroup.bind(actions)),
      row('fit', 'canvas.menu.fitGroup', actions.fitMenuGroup.bind(actions)),
      row('frames', 'canvas.menu.selectGroup', actions.selectMenuGroup.bind(actions)),
      DIVIDER,
      row('trash', 'canvas.menu.removeGroup', actions.removeMenuGroup.bind(actions), {
        danger: true,
      }),
    ];
  }

  private canvasEntries(): MenuEntry[] {
    const actions = this.actions;
    return [
      row('plus', 'canvas.menu.addNode', actions.openPaletteAtMenu.bind(actions), {
        kbdKey: 'canvas.menu.dblClick',
      }),
      row('layers', 'canvas.menu.addGroup', actions.groupAtMenu.bind(actions)),
      row('copy', 'canvas.menu.paste', actions.pasteAtMenu.bind(actions), {
        kbd: 'Ctrl V',
        disabled: !this.service.hasClipboard(),
      }),
      DIVIDER,
      row('frames', 'canvas.menu.selectAll', actions.selectAll.bind(actions), { kbd: 'Ctrl A' }),
      row('fit', 'canvas.menu.fitView', actions.fit.bind(actions, false), { kbd: 'F' }),
    ];
  }

  private fit(): void {
    const request = this.surface.menu();
    const element = this.menu()?.nativeElement;
    if (request && element) {
      const left = Math.min(
        request.client.x,
        window.innerWidth - element.offsetWidth - VIEWPORT_MARGIN,
      );
      const top = Math.min(
        request.client.y,
        window.innerHeight - element.offsetHeight - VIEWPORT_MARGIN,
      );
      element.style.left = `${left}px`;
      element.style.top = `${top}px`;
    }
  }
}

function collapseKey(node: CanvasNode | undefined): LanguageKey {
  return node?.collapsed ? 'canvas.menu.expand' : 'canvas.menu.collapse';
}
