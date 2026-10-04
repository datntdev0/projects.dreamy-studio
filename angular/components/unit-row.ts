import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-unit-row',
  host: {
    class: 'unit-row flex items-start gap-sm min-w-0 p-sm rounded-sm cursor-pointer',
    tabindex: '0',
    '[attr.role]': 'itemRole()',
    '[class.is-active]': 'active()',
    '[attr.aria-selected]': 'active()',
    '(click)': 'picked.emit()',
    '(keydown.enter)': 'pickOnKey($event)',
    '(keydown.space)': 'pickOnKey($event)',
  },
  templateUrl: './unit-row.html',
})
export class UnitRow {
  readonly active = input.required<boolean>();
  readonly name = input.required<string>();
  readonly no = input<number>();
  readonly itemRole = input('treeitem');
  readonly picked = output<void>();
  readonly paddedNo = computed(this.buildPaddedNo.bind(this));

  pickOnKey(event: Event): void {
    if (event.target === event.currentTarget) {
      event.preventDefault();
      this.picked.emit();
    }
  }

  private buildPaddedNo(): string | null {
    const no = this.no();
    return no === undefined ? null : String(no).padStart(2, '0');
  }
}
