import { ChangeDetectionStrategy, Component, computed, ElementRef, inject } from '@angular/core';
import { signal, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { moveMenuFocus } from '@shared/utils/dom';

import { EditorTab } from '../layout.models';
import { TabsService } from '../tabs.service';

const VIEWPORT_MARGIN = 8;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-editor-tab-menu',
  host: {
    class: 'contents',
    '(document:keydown.escape)': 'dismiss()',
    '(document:pointerdown)': 'closeOnOutside($event)',
    '(window:blur)': 'close()',
    '(window:resize)': 'close()',
  },
  imports: [Icon, CoreModule],
  templateUrl: './tab-menu.html',
})
export class EditorTabMenu {
  private readonly tabs = inject(TabsService);
  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');
  private trigger: HTMLElement | null = null;

  readonly tab = signal<EditorTab | null>(null);
  readonly canClose = computed(this.isClosable.bind(this));
  readonly canCloseAll = computed(this.hasClosable.bind(this));
  readonly canCloseOthers = computed(this.hasClosableOthers.bind(this));

  close(): void {
    if (this.tab()) {
      this.tab.set(null);
      this.trigger = null;
      this.menu().nativeElement.hidePopover();
    }
  }

  closeAllTabs(): void {
    this.close();
    this.tabs.closeAll();
  }

  closeOnOutside(event: Event): void {
    if (!this.menu().nativeElement.contains(event.target as Node)) {
      this.close();
    }
  }

  closeOtherTabs(): void {
    const tab = this.tab();
    this.close();
    if (tab) {
      this.tabs.closeOthers(tab.id);
    }
  }

  closeTab(): void {
    const tab = this.tab();
    this.close();
    if (tab) {
      this.tabs.close(tab.id);
    }
  }

  dismiss(): void {
    const trigger = this.trigger;
    this.close();
    trigger?.focus();
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Tab') {
      this.close();
      return;
    }
    moveMenuFocus(this.menu().nativeElement, event);
  }

  open(tab: EditorTab, event: MouseEvent): void {
    event.preventDefault();
    this.close();
    this.trigger = event.currentTarget as HTMLElement;
    this.tab.set(tab);
    this.place(event.clientX, event.clientY);
  }

  private hasClosable(): boolean {
    return this.tabs.tabs().some((tab) => tab.closable);
  }

  private hasClosableOthers(): boolean {
    const id = this.tab()?.id;
    return this.tabs.tabs().some((tab) => tab.closable && tab.id !== id);
  }

  private isClosable(): boolean {
    return this.tab()?.closable ?? false;
  }

  private place(clientX: number, clientY: number): void {
    const menu = this.menu().nativeElement;
    menu.showPopover();
    const maxLeft = window.innerWidth - menu.offsetWidth - VIEWPORT_MARGIN;
    const maxTop = window.innerHeight - menu.offsetHeight - VIEWPORT_MARGIN;
    menu.style.left = `${Math.min(clientX, maxLeft)}px`;
    menu.style.top = `${Math.min(clientY, maxTop)}px`;
    menu.focus();
  }
}
