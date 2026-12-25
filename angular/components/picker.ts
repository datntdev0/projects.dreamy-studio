import { ChangeDetectionStrategy, Component, computed, ElementRef, input } from '@angular/core';
import { output, signal, ViewChild } from '@angular/core';
import { fieldValue, moveMenuFocus } from '@shared/utils/dom';
import { placePopover, PopoverAlign } from '@shared/utils/popover';

import { Icon } from './icon';

export type PickerTone = 'warning';

export type PickerOption = {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  icon?: string;
  meta?: string;
  keywords?: string;
  tone?: PickerTone;
};

export type PickerAlign = PopoverAlign;

export type PickerVariant = 'select' | 'primary';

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
  readonly openChange = output<boolean>();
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
    this.openChange.emit(opened);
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

  show(): void {
    this.trigger.nativeElement.focus();
    this.menu.nativeElement.showPopover();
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
    placePopover(this.trigger.nativeElement, this.menu.nativeElement, this.align());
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
