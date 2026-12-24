import { Directive, ElementRef, inject, signal } from '@angular/core';

import { TabsService } from '../tabs.service';

interface TabPress {
  id: string;
  pointerId: number;
  startX: number;
}

const DRAG_THRESHOLD = 5;
const SCROLL_EDGE = 24;
const SCROLL_STEP = 16;
const PRIMARY_BUTTON = 1;

@Directive({
  selector: '[appEditorTabDrag]',
  exportAs: 'appEditorTabDrag',
  host: {
    '(pointerdown)': 'press($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'end()',
    '(pointercancel)': 'end()',
    '(lostpointercapture)': 'end()',
  },
})
export class EditorTabDrag {
  private readonly list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly tabs = inject(TabsService);
  private pressed: TabPress | null = null;

  readonly draggingId = signal<string | null>(null);

  end(): void {
    this.pressed = null;
    this.draggingId.set(null);
  }

  move(event: PointerEvent): void {
    if (!this.pressed || event.pointerId !== this.pressed.pointerId) {
      return;
    }
    if ((event.buttons & PRIMARY_BUTTON) === 0) {
      this.end();
      return;
    }
    if (this.draggingId() === null && !this.begin(this.pressed, event.clientX)) {
      return;
    }
    this.scrollAtEdge(event.clientX);
    this.tabs.move(this.pressed.id, this.targetIndex(this.pressed.id, event.clientX));
  }

  press(event: PointerEvent): void {
    const target = event.target as Element;
    const id = target.closest<HTMLElement>('.etab:not(.is-fixed)')?.dataset['tabId'];
    if (event.button !== 0 || !id || target.closest('.etab-close')) {
      return;
    }
    this.pressed = { id, pointerId: event.pointerId, startX: event.clientX };
  }

  private begin(pressed: TabPress, clientX: number): boolean {
    if (Math.abs(clientX - pressed.startX) < DRAG_THRESHOLD) {
      return false;
    }
    this.list.setPointerCapture?.(pressed.pointerId);
    this.draggingId.set(pressed.id);
    return true;
  }

  private scrollAtEdge(clientX: number): void {
    const rect = this.list.getBoundingClientRect();
    if (clientX < rect.left + SCROLL_EDGE) {
      this.list.scrollLeft -= SCROLL_STEP;
    } else if (clientX > rect.right - SCROLL_EDGE) {
      this.list.scrollLeft += SCROLL_STEP;
    }
  }

  private targetIndex(id: string, clientX: number): number {
    let index = 0;
    for (const element of this.list.querySelectorAll<HTMLElement>('.etab')) {
      const rect = element.getBoundingClientRect();
      if (element.dataset['tabId'] !== id && rect.left + rect.width / 2 < clientX) {
        index++;
      }
    }
    return index;
  }
}
