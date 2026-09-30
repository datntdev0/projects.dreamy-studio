import { ChangeDetectionStrategy, Component, computed, ElementRef, input } from '@angular/core';
import { output, signal, ViewChild } from '@angular/core';
import { fieldValue } from '@shared/utils/dom';
import { placePopover } from '@shared/utils/popover';

import { Icon } from './icon';
import { PickerOption } from './picker';

export interface ComboboxValue {
  value: string | null;
  label: string;
}

let comboboxId = 0;

function sameText(first: string, second: string): boolean {
  return first.trim().toLowerCase() === second.trim().toLowerCase();
}

function matches(needle: string, option: PickerOption): boolean {
  return `${option.label} ${option.keywords ?? ''}`.toLowerCase().includes(needle);
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-combobox',
  imports: [Icon],
  templateUrl: './combobox.html',
})
export class Combobox {
  @ViewChild('field', { static: true }) private field!: ElementRef<HTMLInputElement>;
  @ViewChild('box', { static: true }) private box!: ElementRef<HTMLElement>;
  @ViewChild('menu', { static: true }) private menu!: ElementRef<HTMLElement>;

  readonly label = input('');
  readonly options = input<PickerOption[]>([]);
  readonly value = input<string | null>(null);
  readonly text = input('');
  readonly placeholder = input('');
  readonly disabled = input(false);
  readonly emptyText = input('');
  readonly commit = output<ComboboxValue>();
  readonly menuId = `ds-combobox-${++comboboxId}`;
  readonly open = signal(false);
  readonly draft = signal<string | null>(null);
  readonly active = signal(-1);
  readonly shown = computed(this.buildShown.bind(this));
  readonly visible = computed(this.buildVisible.bind(this));

  onFocus(): void {
    this.show();
  }

  onInput(event: Event): void {
    this.draft.set(fieldValue(event));
    this.active.set(-1);
    this.show();
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.show();
      this.move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.confirm();
    } else if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      this.draft.set(null);
      this.hide();
    }
  }

  onBlur(): void {
    this.commitDraft();
    this.hide();
  }

  toggle(): void {
    if (this.open()) {
      this.hide();
      return;
    }
    this.field.nativeElement.focus();
    this.show();
  }

  keepFocus(event: Event): void {
    event.preventDefault();
  }

  pick(option: PickerOption): void {
    this.draft.set(null);
    this.hide();
    if (option.value !== this.value() || option.label !== this.text()) {
      this.commit.emit({ value: option.value, label: option.label });
    }
  }

  clear(): void {
    this.draft.set(null);
    this.hide();
    this.commit.emit({ value: null, label: '' });
  }

  startsGroup(index: number): boolean {
    const options = this.visible();
    const group = options[index].group;
    return group !== undefined && (index === 0 || options[index - 1].group !== group);
  }

  private confirm(): void {
    const option = this.visible()[this.active()];
    if (option) {
      this.pick(option);
      return;
    }
    this.commitDraft();
    this.hide();
  }

  private commitDraft(): void {
    const draft = this.draft();
    this.draft.set(null);
    if (draft === null || sameText(draft, this.text())) {
      return;
    }
    const label = draft.trim();
    const match = this.options().find((option) => sameText(option.label, label));
    this.commit.emit(match ? { value: match.value, label: match.label } : { value: null, label });
  }

  private move(step: number): void {
    const count = this.visible().length;
    if (count > 0) {
      this.active.set((this.active() + step + count) % count);
    }
  }

  private show(): void {
    if (this.disabled() || this.open()) {
      return;
    }
    placePopover(this.box.nativeElement, this.menu.nativeElement, 'start');
    this.menu.nativeElement.showPopover();
    this.open.set(true);
  }

  private hide(): void {
    if (this.open()) {
      this.menu.nativeElement.hidePopover();
      this.open.set(false);
    }
    this.active.set(-1);
  }

  private buildShown(): string {
    return this.draft() ?? this.text();
  }

  private buildVisible(): PickerOption[] {
    const draft = this.draft();
    const needle = draft === null ? '' : draft.trim().toLowerCase();
    return needle ? this.options().filter(matches.bind(null, needle)) : this.options();
  }
}
