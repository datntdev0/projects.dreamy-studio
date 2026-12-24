import { NgClass, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component } from '@angular/core';
import { contentChildren, Directive, ElementRef, EventEmitter, HostBinding } from '@angular/core';
import { HostListener, inject, input, OnChanges, Output, output, signal } from '@angular/core';
import { SimpleChanges, TemplateRef, ViewChild } from '@angular/core';
import { fieldValue, moveMenuFocus } from '@shared/utils/dom';

import { FormOption } from './form';
import { Icon } from './icon';
import { LazySentinel, LazyWindow } from './lazy-list';
import { Picker } from './picker';

export type DatatableSortDirection = 'asc' | 'desc';

export type DatatableSort = { key: string; direction: DatatableSortDirection };

export type DatatableColumn = {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  width?: string;
  ellipsis?: boolean;
  editable?: boolean;
  editor?: 'text' | 'select';
  options?: FormOption[];
  sortable?: boolean;
  sortFirst?: DatatableSortDirection;
};

export type DatatableRow = object;

export type DatatableVariant = 'card' | 'fill';

export type DatatableRowEvent = { row: DatatableRow; event: Event };

export type DatatableCellEdit = {
  row: DatatableRow;
  key: string;
  value: string;
  previousValue: unknown;
};

export type DatatableAction = {
  key: string;
  label: string;
  icon?: string;
  danger?: boolean;
  disabled?: boolean;
  handler: (row: DatatableRow) => void;
};

export type DatatableActions = DatatableAction[] | ((row: DatatableRow) => DatatableAction[]);

const MENU_GAP = 4;

type DatatableCellContext = { $implicit: DatatableRow };

@Directive({ selector: 'ng-template[dsCell]' })
export class DatatableCell {
  readonly key = input('', { alias: 'dsCell' });

  readonly template = inject<TemplateRef<DatatableCellContext>>(TemplateRef);
}

@Directive({ selector: 'ng-template[dsEmpty]' })
export class DatatableEmpty {
  readonly template = inject<TemplateRef<unknown>>(TemplateRef);
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-datatable',
  imports: [NgClass, NgTemplateOutlet, Icon, LazySentinel, Picker],
  templateUrl: './datatable.html',
})
export class Datatable implements OnChanges {
  readonly columns = input<DatatableColumn[]>([]);
  readonly rows = input<DatatableRow[]>([]);
  readonly trackKey = input<string | null>(null);
  readonly selectedIndex = input(-1);
  readonly emptyMessage = input('No data');
  readonly rowClass = input<((row: DatatableRow) => Record<string, boolean>) | null>(null);
  readonly rowTestId = input('datatable-row');
  readonly minWidth = input('');
  readonly variant = input<DatatableVariant>('card');
  readonly actions = input<DatatableActions | null>(null);
  readonly actionsLabel = input('Actions');
  readonly lazy = input<LazyWindow | null>(null);
  readonly canEdit = input<((row: DatatableRow, column: DatatableColumn) => boolean) | null>(null);
  readonly sort = input<DatatableSort | null>(null);
  readonly rowSelected = output<number>();
  readonly rowClick = output<DatatableRowEvent>();
  @Output() readonly rowDblClick = new EventEmitter<DatatableRowEvent>();
  readonly rowEnter = output<DatatableRowEvent>();
  readonly rowPointerDown = output<DatatableRowEvent>();
  readonly cellEdit = output<DatatableCellEdit>();
  readonly sortChange = output<DatatableSort | null>();

  @ViewChild('header') private header?: ElementRef<HTMLElement>;
  @ViewChild('menu', { static: true }) private menu!: ElementRef<HTMLElement>;
  @ViewChild(Picker) private picker?: Picker;

  private readonly changes = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private editDraft = '';
  private menuTrigger: HTMLElement | null = null;

  readonly menuRow = signal<DatatableRow | null>(null);
  readonly menuActions = signal<DatatableAction[]>([]);
  readonly editing = signal<{ row: DatatableRow; key: string } | null>(null);

  private readonly cellTemplates = contentChildren(DatatableCell);
  private readonly emptyTemplates = contentChildren(DatatableEmpty);

  @HostBinding('class.is-fill')
  get isFill(): boolean {
    return this.variant() === 'fill';
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['rows'] || changes['actions']) {
      this.closeMenu();
    }
    const edit = this.editing();
    if (changes['rows'] && edit && !this.rows().includes(edit.row)) {
      this.finishEdit(false, null);
    }
  }

  get hasActions(): boolean {
    return this.actions() !== null;
  }

  cellTemplate(key: string): TemplateRef<DatatableCellContext> | null {
    for (const cell of this.cellTemplates()) {
      if (cell.key() === key) {
        return cell.template;
      }
    }
    return null;
  }

  emptyTemplate(): TemplateRef<unknown> | null {
    return this.emptyTemplates()[0]?.template ?? null;
  }

  cellValue(row: DatatableRow, key: string): unknown {
    return Reflect.get(row, key);
  }

  textValue(row: DatatableRow, key: string): string {
    return String(this.cellValue(row, key) ?? '');
  }

  displayValue(row: DatatableRow, column: DatatableColumn): unknown {
    const value = this.cellValue(row, column.key);
    return column.options?.find((option) => option.value === value)?.label ?? value;
  }

  trackRow(index: number, row: DatatableRow): unknown {
    const trackKey = this.trackKey();
    return trackKey ? (this.cellValue(row, trackKey) ?? index) : index;
  }

  rowClasses(row: DatatableRow): Record<string, boolean> {
    return this.rowClass()?.(row) ?? {};
  }

  onPointerDown(row: DatatableRow, event: PointerEvent): void {
    this.rowPointerDown.emit({ row, event });
  }

  select(index: number): void {
    this.rowSelected.emit(index);
  }

  onRowClick(row: DatatableRow, index: number, event: MouseEvent): void {
    this.select(index);
    this.rowClick.emit({ row, event });
  }

  onRowDblClick(row: DatatableRow, event: MouseEvent): void {
    this.rowDblClick.emit({ row, event });
  }

  onRowEnter(row: DatatableRow, index: number, event: Event): void {
    this.select(index);
    this.rowEnter.emit({ row, event });
  }

  onRowSpace(index: number, event: Event): void {
    this.select(index);
    event.preventDefault();
  }

  sortDirection(column: DatatableColumn): DatatableSortDirection | null {
    const sort = this.sort();
    return sort?.key === column.key ? sort.direction : null;
  }

  ariaSort(column: DatatableColumn): 'ascending' | 'descending' | 'none' | null {
    if (!column.sortable) {
      return null;
    }
    const direction = this.sortDirection(column);
    if (!direction) {
      return 'none';
    }
    return direction === 'asc' ? 'ascending' : 'descending';
  }

  sortIcon(column: DatatableColumn): string {
    const direction = this.sortDirection(column) ?? column.sortFirst ?? 'asc';
    return direction === 'asc' ? 'arrow-up' : 'arrow-down';
  }

  toggleSort(column: DatatableColumn): void {
    const first = column.sortFirst ?? 'asc';
    const current = this.sortDirection(column);
    if (!current) {
      this.sortChange.emit({ key: column.key, direction: first });
    } else if (current === first) {
      this.sortChange.emit({ key: column.key, direction: first === 'asc' ? 'desc' : 'asc' });
    } else {
      this.sortChange.emit(null);
    }
  }

  syncHeaderScroll(event: Event): void {
    if (this.header) {
      this.header.nativeElement.scrollLeft = (event.target as HTMLElement).scrollLeft;
    }
  }

  isEditable(row: DatatableRow, column: DatatableColumn): boolean {
    return !!column.editable && (this.canEdit()?.(row, column) ?? true);
  }

  isEditing(row: DatatableRow, key: string): boolean {
    const edit = this.editing();
    return edit?.row === row && edit.key === key;
  }

  onCellDblClick(row: DatatableRow, column: DatatableColumn, event: MouseEvent): void {
    if (!this.isEditable(row, column)) {
      return;
    }
    event.stopPropagation();
    this.startEdit(row, column.key);
  }

  onRowEdit(row: DatatableRow, event: Event): void {
    const column = this.columns().find((item) => this.isEditable(row, item));
    if (!column || event.target !== event.currentTarget) {
      return;
    }
    event.preventDefault();
    this.startEdit(row, column.key);
  }

  onEditInput(event: Event): void {
    this.editDraft = fieldValue(event);
  }

  onEditSelect(value: string): void {
    this.editDraft = value;
    this.finishEdit(true, this.editingCell());
  }

  onEditToggle(row: DatatableRow, key: string, open: boolean): void {
    if (open || !this.isEditing(row, key)) {
      return;
    }
    const cell = this.editingCell();
    this.finishEdit(false, cell?.contains(document.activeElement) ? cell : null);
  }

  onEditKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      this.finishEdit(event.key === 'Enter', event.currentTarget as HTMLElement);
    }
  }

  onEditBlur(): void {
    this.finishEdit(true, null);
  }

  stopEditEvent(event: Event): void {
    event.stopPropagation();
  }

  actionsFor(row: DatatableRow): DatatableAction[] {
    const actions = this.actions();
    if (!actions) {
      return [];
    }
    return typeof actions === 'function' ? actions(row) : actions;
  }

  toggleMenu(row: DatatableRow, event: Event): void {
    event.stopPropagation();
    const trigger = event.currentTarget as HTMLElement;
    const wasOpen = this.menuTrigger === trigger;
    this.closeMenu();
    if (wasOpen) {
      return;
    }
    this.menuTrigger = trigger;
    this.menuRow.set(row);
    this.menuActions.set(this.actionsFor(row));
    this.changes.detectChanges();
    this.placeMenu(trigger);
  }

  stopRowEvent(event: Event): void {
    event.stopPropagation();
  }

  runAction(action: DatatableAction): void {
    const row = this.menuRow();
    const trigger = this.menuTrigger;
    this.closeMenu();
    if (!row || action.disabled) {
      return;
    }
    trigger?.focus();
    action.handler(row);
  }

  onMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Tab') {
      this.closeMenu();
      return;
    }
    moveMenuFocus(this.menu.nativeElement, event);
  }

  @HostListener('document:keydown.escape')
  closeMenuOnEscape(): void {
    const trigger = this.menuTrigger;
    this.closeMenu();
    trigger?.focus();
  }

  @HostListener('document:click')
  @HostListener('window:resize')
  closeMenu(): void {
    if (!this.menuTrigger) {
      return;
    }
    this.menuTrigger = null;
    this.menuRow.set(null);
    this.menuActions.set([]);
    this.menu.nativeElement.hidePopover();
  }

  private placeMenu(trigger: HTMLElement): void {
    const menu = this.menu.nativeElement;
    menu.showPopover();
    const anchor = trigger.getBoundingClientRect();
    const size = menu.getBoundingClientRect();
    const fitsBelow = anchor.bottom + MENU_GAP + size.height <= window.innerHeight;
    const fitsAbove = anchor.top - MENU_GAP - size.height >= 0;
    const top =
      fitsBelow || !fitsAbove ? anchor.bottom + MENU_GAP : anchor.top - MENU_GAP - size.height;
    const left = Math.max(
      MENU_GAP,
      Math.min(anchor.right - size.width, window.innerWidth - size.width - MENU_GAP),
    );
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    menu.querySelector<HTMLElement>('button:not([disabled])')?.focus();
  }

  private startEdit(row: DatatableRow, key: string): void {
    this.finishEdit(true, null);
    this.closeMenu();
    this.editDraft = this.textValue(row, key);
    this.editing.set({ row, key });
    this.changes.detectChanges();
    if (this.picker) {
      this.picker.show();
      return;
    }
    const input = this.host.nativeElement.querySelector<HTMLInputElement>(
      '[data-testid="datatable-cell-input"]',
    );
    input?.focus();
    input?.select();
  }

  private editingCell(): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>('td.is-editing');
  }

  private finishEdit(commit: boolean, input: HTMLElement | null): void {
    const edit = this.editing();
    if (!edit) {
      return;
    }
    this.editing.set(null);
    const previousValue = this.cellValue(edit.row, edit.key);
    if (commit && this.editDraft !== String(previousValue ?? '')) {
      this.cellEdit.emit({ row: edit.row, key: edit.key, value: this.editDraft, previousValue });
    }
    input?.closest('tr')?.focus();
  }
}
