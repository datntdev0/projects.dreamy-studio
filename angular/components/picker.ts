import { ChangeDetectionStrategy, Component, computed, ElementRef, input } from '@angular/core';
import { output, signal, ViewChild } from '@angular/core';
import { fieldValue, moveMenuFocus } from '@shared/utils/dom';

import { Icon } from './icon';

export type PickerOption = {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  icon?: string;
  meta?: string;
  keywords?: string;
};

export type PickerAlign = 'start' | 'end';

export type PickerVariant = 'select' | 'primary';

const PICKER_GAP = 4;

let pickerId = 0;

function matchesNeedle(needle: string, option: PickerOption): boolean {
  const text = `${option.label} ${option.keywords ?? ''}`.toLowerCase();
  return text.includes(needle);
}

export function toPickerOptions<T extends string>(
  values: readonly T[],
  labelOf: (value: T) => string,
): PickerOption[] {
  const options: PickerOption[] = [];
  for (const value of values) {
    options.push({ value, label: labelOf(value) });
  }
  return options;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-picker',
  imports: [Icon],
  templateUrl: './picker.html',
})
export class Picker {
  @ViewChild('trigger', { static: true }) private trigger!: ElementRef<HTMLButtonElement>;
  @ViewChild('menu', { static: true }) private menu!: ElementRef<HTMLElement>;
  @ViewChild('search') private search?: ElementRef<HTMLInputElement>;

  readonly label = input('');
  readonly options = input<PickerOption[]>([]);
  readonly value = input('');
  readonly align = input<PickerAlign>('start');
  readonly variant = input<PickerVariant>('select');
  readonly icon = input('');
  readonly placeholder = input('');
  readonly disabled = input(false);
  readonly searchable = input(false);
  readonly searchPlaceholder = input('');
  readonly emptyText = input('');
  readonly valueChange = output<string>();
  readonly menuId = `ds-picker-${++pickerId}`;
  readonly open = signal(false);
  readonly query = signal('');
  readonly current = computed(this.findCurrent.bind(this));
  readonly visible = computed(this.findVisible.bind(this));

  onBeforeToggle(event: Event): void {
    if ((event as ToggleEvent).newState === 'open') {
      this.place();
    }
  }

  onToggle(event: Event): void {
    const opened = (event as ToggleEvent).newState === 'open';
    this.open.set(opened);
    if (!opened) {
      this.query.set('');
      return;
    }
    this.focusSelected();
  }

  onSearch(event: Event): void {
    this.query.set(fieldValue(event));
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Tab') {
      this.menu.nativeElement.hidePopover();
      return;
    }
    moveMenuFocus(this.menu.nativeElement, event);
  }

  choose(value: string): void {
    this.menu.nativeElement.hidePopover();
    this.trigger.nativeElement.focus();
    if (value !== this.value()) {
      this.valueChange.emit(value);
    }
  }

  startsGroup(index: number): boolean {
    const options = this.visible();
    const group = options[index].group;
    return group !== undefined && (index === 0 || options[index - 1].group !== group);
  }

  private findCurrent(): PickerOption | null {
    return this.options().find(this.isSelected.bind(this)) ?? null;
  }

  private isSelected(option: PickerOption): boolean {
    return option.value === this.value();
  }

  private findVisible(): PickerOption[] {
    const needle = this.query().trim().toLowerCase();
    if (needle === '') {
      return this.options();
    }
    return this.options().filter(matchesNeedle.bind(null, needle));
  }

  private place(): void {
    const anchor = this.trigger.nativeElement.getBoundingClientRect();
    const style = this.menu.nativeElement.style;
    const below = window.innerHeight - anchor.bottom - PICKER_GAP * 2;
    const above = anchor.top - PICKER_GAP * 2;
    style.minWidth = `${anchor.width}px`;
    this.placeHorizontally(anchor, style);
    if (below >= above) {
      style.top = `${anchor.bottom + PICKER_GAP}px`;
      style.bottom = 'auto';
      style.maxHeight = `${below}px`;
      return;
    }
    style.top = 'auto';
    style.bottom = `${window.innerHeight - anchor.top + PICKER_GAP}px`;
    style.maxHeight = `${above}px`;
  }

  private placeHorizontally(anchor: DOMRect, style: CSSStyleDeclaration): void {
    if (this.align() === 'end') {
      const right = Math.max(PICKER_GAP, window.innerWidth - anchor.right);
      style.left = 'auto';
      style.right = `${right}px`;
      style.maxWidth = `${window.innerWidth - right - PICKER_GAP}px`;
      return;
    }
    const left = Math.max(PICKER_GAP, anchor.left);
    style.left = `${left}px`;
    style.right = 'auto';
    style.maxWidth = `${window.innerWidth - left - PICKER_GAP}px`;
  }

  private focusSelected(): void {
    const menu = this.menu.nativeElement;
    const field = this.search?.nativeElement;
    if (field) {
      field.focus();
      menu
        .querySelector<HTMLElement>('[aria-selected="true"]')
        ?.scrollIntoView({ block: 'nearest' });
      return;
    }
    const item =
      menu.querySelector<HTMLElement>('[aria-selected="true"]') ??
      menu.querySelector<HTMLElement>('button');
    item?.scrollIntoView({ block: 'nearest' });
    item?.focus();
  }
}
