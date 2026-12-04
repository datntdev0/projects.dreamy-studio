import { ChangeDetectionStrategy, Component, effect, HostListener, inject } from '@angular/core';
import { Cover, coverBackground } from '@components/cover';
import { Datatable, DatatableAction, DatatableCell, DatatableColumn } from '@components/datatable';
import { DatatableRowEvent } from '@components/datatable';
import { Icon } from '@components/icon';
import { TabsService } from '@layout/tabs.service';
import { analyzedOf, displayName, hasCustomName, NovelLang } from '@services/models/novel.models';
import { NovelSummary, translatedOf } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue, isDeleteShortcut, isModalOpen } from '@shared/utils/dom';
import { formatCount } from '@shared/utils/format';

import { NovelProgressFrac } from '../_components/progress-frac.component';
import { NovelChaptersService } from '../novel.chapters.service';
import { NovelConfirmService } from '../novel.confirm.service';
import { NovelDialogsService } from '../novel.dialogs.service';
import { NovelExportService } from '../novel.export.service';
import { NovelViewMode } from '../novel.models';
import { NovelService } from '../novel.service';

const INTERACTIVE_SELECTOR = 'button';

function isInside(target: EventTarget | null, selector: string): boolean {
  return target instanceof Element && target.closest(selector) !== null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-management-panel',
  host: { class: 'contents' },
  imports: [Datatable, DatatableCell, Icon, CoreModule, Cover, NovelProgressFrac],
  templateUrl: './container.panel.html',
})
export class NovelManagementPanel {
  private readonly languageService = inject(LanguageService);
  private readonly tabs = inject(TabsService);
  private readonly reader = inject(NovelChaptersService);
  private readonly dialogs = inject(NovelDialogsService);
  private readonly confirms = inject(NovelConfirmService);
  private readonly exports = inject(NovelExportService);

  readonly novels = inject(NovelService);

  readonly tableRowClass = (row: object): Record<string, boolean> => ({
    'is-selected': this.novels.selectedId() === this.novelOf(row).id,
  });

  readonly tableActions = (row: object): DatatableAction[] => [
    {
      key: 'export',
      label: this.languageService.translate('novel.list.export'),
      icon: 'download',
      disabled: !this.exports.canExport(this.novelOf(row)),
      handler: this.exportRow.bind(this),
    },
    {
      key: 'delete',
      label: this.languageService.translate('novel.list.delete'),
      icon: 'trash',
      danger: true,
      handler: this.removeRow.bind(this),
    },
  ];

  get tableColumns(): DatatableColumn[] {
    return [
      {
        key: 'title',
        label: this.languageService.translate('common.novel'),
        ellipsis: true,
      },
      {
        key: 'source',
        label: this.languageService.translate('novel.list.col.source'),
        width: '64px',
      },
      {
        key: 'chapters',
        label: this.languageService.translate('common.chapters'),
        align: 'right',
        width: '80px',
      },
      {
        key: 'words',
        label: this.languageService.translate('novel.list.col.words'),
        align: 'right',
        width: '88px',
      },
      {
        key: 'progress',
        label: this.languageService.translate('common.progress'),
        width: '96px',
      },
    ];
  }

  constructor() {
    effect(this.loadCovers.bind(this));
  }

  nameOf(novel: NovelSummary): string {
    return displayName(novel);
  }

  authorOf(novel: NovelSummary): string {
    return novel.author || this.languageService.translate('novel.author.unknown');
  }

  subtitleOf(novel: NovelSummary): string {
    const author = this.authorOf(novel);
    return hasCustomName(novel) ? `${novel.title} · ${author}` : author;
  }

  fmt(value: number): string {
    return formatCount(value);
  }

  translatedOf(novel: NovelSummary): number {
    return translatedOf(novel);
  }

  analyzedOf(novel: NovelSummary): number {
    return analyzedOf(novel);
  }

  imageOf(novel: NovelSummary): string {
    return this.novels.coverUrl(novel) ?? '';
  }

  hasImage(novel: NovelSummary): boolean {
    return this.imageOf(novel) !== '';
  }

  backgroundOf(novel: NovelSummary): string {
    return coverBackground(this.imageOf(novel));
  }

  isSelected(id: number): boolean {
    return this.novels.selectedId() === id;
  }

  isViewActive(mode: NovelViewMode): boolean {
    return this.novels.view() === mode;
  }

  setView(mode: NovelViewMode): void {
    this.novels.setView(mode);
  }

  onQuery(event: Event): void {
    this.novels.setQuery(fieldValue(event));
  }

  onSelect(id: number, event: Event): void {
    const second = event instanceof MouseEvent && event.detail >= 2;
    this.novels.select(!second && this.novels.selectedId() === id ? null : id);
  }

  novelOf(row: object): NovelSummary {
    return row as NovelSummary;
  }

  exportRow(row: object): void {
    void this.exports.exportNovel(this.novelOf(row));
  }

  removeRow(row: object): void {
    this.confirms.deleteNovels([this.novelOf(row).id]);
  }

  onTableDoubleClick(event: DatatableRowEvent): void {
    this.onDoubleClick(event.event as MouseEvent, this.novelOf(event.row));
  }

  onTableEnter(event: DatatableRowEvent): void {
    this.onEnter(event.event, this.novelOf(event.row));
  }

  onDoubleClick(event: MouseEvent, novel: NovelSummary): void {
    if (!isInside(event.target, INTERACTIVE_SELECTOR)) {
      this.open(novel);
    }
  }

  onEnter(event: Event, novel: NovelSummary): void {
    if (event.target === event.currentTarget) {
      this.open(novel);
    }
  }

  open(novel: NovelSummary): void {
    this.tabs.openNovel(novel.id, displayName(novel));
    void this.reader.openNovel(novel.id);
  }

  toggleLang(lang: NovelLang): void {
    this.novels.toggleLangFilter(lang);
  }

  toggleTag(tag: string): void {
    this.novels.toggleTagFilter(tag);
  }

  openCreate(): void {
    this.dialogs.openCreate();
  }

  openImport(): void {
    this.dialogs.openImport();
  }

  @HostListener('document:keydown', ['$event'])
  onDeleteKey(event: KeyboardEvent): void {
    if (!isDeleteShortcut(event)) {
      return;
    }
    const id = this.novels.selectedId();
    if (this.isModalOpen() || id === null) {
      return;
    }
    this.confirms.deleteNovels([id]);
  }

  private isModalOpen(): boolean {
    const dialogs = this.dialogs;
    const tracked = dialogs.createOpen() || dialogs.importOpen();
    return tracked || isModalOpen();
  }

  private loadCovers(): void {
    for (const novel of this.novels.visible()) {
      this.novels.ensureCover(novel);
    }
  }
}
