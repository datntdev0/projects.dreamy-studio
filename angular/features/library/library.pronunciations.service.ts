import { computed, inject, Injectable, signal } from '@angular/core';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageService } from '@shared/language/language.service';

import {
  PronunciationDraft,
  PronunciationEntry,
  PronunciationPatch,
} from './library.pronunciations.models';
import {
  draftConflicts,
  entryById,
  filterEntries,
  isDraftComplete,
  toggledIds,
} from './library.pronunciations.rules';
import { LibraryVoiceService } from './library.voices.service';

const SEED_ENTRIES: PronunciationEntry[] = [
  {
    id: 1,
    term: 'TP.HCM',
    pronunciation: 'thành phố Hồ Chí Minh',
    caseSensitive: true,
    enabled: true,
    scope: 'global',
    voiceIds: [],
  },
  {
    id: 2,
    term: 'km',
    pronunciation: 'ki lô mét',
    caseSensitive: true,
    enabled: true,
    scope: 'global',
    voiceIds: [],
  },
  {
    id: 3,
    term: 'AI',
    pronunciation: 'ây ai',
    caseSensitive: false,
    enabled: false,
    scope: 'global',
    voiceIds: [],
  },
  {
    id: 4,
    term: 'Dreamy',
    pronunciation: 'đri mi',
    caseSensitive: false,
    enabled: true,
    scope: 'voices',
    voiceIds: [],
  },
];

@Injectable({ providedIn: 'root' })
export class LibraryPronunciationService {
  private readonly voiceService = inject(LibraryVoiceService);
  private readonly dialogs = inject(DialogService);
  private readonly languageService = inject(LanguageService);
  private nextId = SEED_ENTRIES.length + 1;

  readonly items = signal<PronunciationEntry[]>(SEED_ENTRIES);
  readonly selectedId = signal<number | null>(null);
  readonly query = signal('');
  readonly createOpen = signal(false);
  readonly voices = this.voiceService.items;
  readonly visible = computed(this.buildVisible.bind(this));
  readonly selected = computed(this.findSelected.bind(this));
  readonly total = computed(this.countAll.bind(this));

  ensureLoaded(): Promise<void> {
    return this.voiceService.ensureLoaded();
  }

  select(id: number | null): void {
    this.selectedId.set(id);
  }

  openCreate(): void {
    this.createOpen.set(true);
  }

  closeCreate(): void {
    this.createOpen.set(false);
  }

  isDuplicate(draft: PronunciationDraft): boolean {
    return draftConflicts(this.items(), draft);
  }

  canCreate(draft: PronunciationDraft): boolean {
    return isDraftComplete(draft) && !this.isDuplicate(draft);
  }

  create(draft: PronunciationDraft): void {
    if (!this.canCreate(draft)) return;
    const entry: PronunciationEntry = {
      id: this.nextId++,
      term: draft.term.trim(),
      pronunciation: draft.pronunciation.trim(),
      caseSensitive: draft.caseSensitive,
      enabled: true,
      scope: 'global',
      voiceIds: [],
    };
    this.items.update((items) => [entry, ...items]);
    this.selectedId.set(entry.id);
  }

  update(id: number, patch: PronunciationPatch): void {
    this.items.update((items) => items.map((item) => this.patched(item, id, patch)));
  }

  toggleVoice(id: number, voiceId: number): void {
    const entry = entryById(this.items(), id);
    if (entry) this.update(id, { voiceIds: toggledIds(entry.voiceIds, voiceId) });
  }

  remove(id: number): void {
    this.items.update((items) => items.filter((item) => item.id !== id));
    if (this.selectedId() === id) this.selectedId.set(null);
  }

  confirmRemove(id: number): Promise<boolean> {
    const entry = entryById(this.items(), id);
    if (!entry) return Promise.resolve(false);
    const translate = this.languageService.translate.bind(this.languageService);
    return this.dialogs.ask({
      title: translate('library.pronunciation.delete.title'),
      eyebrow: translate('library.cap'),
      closeLabel: translate('library.pronunciation.delete.close'),
      message: translate('library.pronunciation.delete.question', { term: entry.term }),
      warning: translate('library.pronunciation.delete.warning'),
      confirmLabel: translate('common.delete'),
      confirmIcon: 'trash',
      onConfirm: this.discard.bind(this, id),
    });
  }

  private discard(id: number): Promise<void> {
    this.remove(id);
    return Promise.resolve();
  }

  private patched(
    item: PronunciationEntry,
    id: number,
    patch: PronunciationPatch,
  ): PronunciationEntry {
    return item.id === id ? { ...item, ...patch } : item;
  }

  private buildVisible(): PronunciationEntry[] {
    return filterEntries(this.items(), this.query());
  }

  private findSelected(): PronunciationEntry | null {
    const id = this.selectedId();
    return id === null ? null : entryById(this.items(), id);
  }

  private countAll(): number {
    return this.items().length;
  }
}
