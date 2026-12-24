import { afterRenderEffect, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { ElementRef, inject, input, output, untracked } from '@angular/core';
import { Datatable, DatatableCell, DatatableColumn } from '@components/datatable';
import { DatatableRow, DatatableRowEvent } from '@components/datatable';
import { LazyList } from '@components/lazy-list';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { ExporterChapterRow, ExporterChapterToggle } from '../exporter.models';
import { shortTime } from '../exporter.rules';

function chapterOf(row: DatatableRow): ExporterChapterRow {
  return row as ExporterChapterRow;
}

function isFree(row: ExporterChapterRow): boolean {
  return row.owner === null;
}

function isSelected(row: ExporterChapterRow): boolean {
  return row.selected;
}

function rowClassOf(row: DatatableRow): Record<string, boolean> {
  const chapter = chapterOf(row);
  return { 'is-selected': chapter.selected, 'is-muted': chapter.owner !== null };
}

function unitIdOfRow(row: ExporterChapterRow): string {
  return row.unit.id;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-sequence-chapters',
  host: { 'data-testid': 'exporter-sequence-chapters', class: 'contents' },
  imports: [CoreModule, Datatable, DatatableCell],
  templateUrl: './sequence-chapters.component.html',
})
export class ExporterSequenceChapters {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly language = inject(LanguageService);

  readonly disabled = input(false);
  readonly focusKey = input<string | null>(null);
  readonly rows = input.required<ExporterChapterRow[]>();
  readonly toggled = output<ExporterChapterToggle>();
  readonly columns = computed(this.buildColumns.bind(this));
  readonly lazy = new LazyList(this.rows, { key: this.focusKey, pinned: isSelected });
  readonly chapterOf = chapterOf;
  readonly rowClassOf = rowClassOf;
  readonly shortTime = shortTime;
  private anchor: number | null = null;

  constructor() {
    afterRenderEffect(this.revealSelected.bind(this));
  }

  pick({ row, event }: DatatableRowEvent): void {
    if (this.disabled()) {
      return;
    }
    const chapter = chapterOf(row);
    const index = this.rows().indexOf(chapter);
    const from = (event as MouseEvent).shiftKey ? (this.anchor ?? index) : index;
    const range = this.rows().slice(Math.min(from, index), Math.max(from, index) + 1);
    this.anchor = index;
    this.toggled.emit({ unitIds: range.map(unitIdOfRow), selected: !chapter.selected });
  }

  setAll(selected: boolean): void {
    this.toggled.emit({ unitIds: this.rows().filter(isFree).map(unitIdOfRow), selected });
  }

  stop(event: Event): void {
    event.stopPropagation();
  }

  private buildColumns(): DatatableColumn[] {
    return [
      { key: 'pick', label: '', width: '36px', align: 'center' },
      { key: 'no', label: '#', width: '52px', align: 'right' },
      { key: 'title', label: this.language.translate('exporter.assemble.chapter') },
      {
        key: 'owner',
        label: this.language.translate('exporter.inspector.sequence'),
        width: '96px',
        align: 'center',
      },
      {
        key: 'duration',
        label: this.language.translate('exporter.inspector.duration'),
        width: '96px',
        align: 'right',
      },
    ];
  }

  private revealSelected(): void {
    this.focusKey();
    untracked(this.scrollToSelected.bind(this));
  }

  private scrollToSelected(): void {
    this.anchor = null;
    const row = this.host.nativeElement.querySelector('tr.is-selected');
    row?.scrollIntoView({ block: 'center' });
  }
}
