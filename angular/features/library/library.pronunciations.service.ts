import { computed, inject, Injectable, signal } from '@angular/core';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryStoreService } from '@services/library-store.service';
import { toLibraryError } from '@services/models/library.models';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { PronunciationDraft, PronunciationEntry } from './library.pronunciations.models';
import { PronunciationPatch } from './library.pronunciations.models';
import { draftConflicts, entriesForVoice } from './library.pronunciations.rules';
import { entryById, filterEntries, isDraftComplete } from './library.pronunciations.rules';
import { toggledIds, voiceDraftConflicts } from './library.pronunciations.rules';
import { libraryErrorKey } from './library.rules';
import { LibraryVoiceService } from './library.voices.service';

@Injectable({ providedIn: 'root' })
export class LibraryPronunciationService {
  private readonly store = inject(LibraryStoreService);
  private readonly context = inject(LibraryContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly voiceService = inject(LibraryVoiceService);
  private readonly dialogs = inject(DialogService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly cache = this.context.pronunciations;

  readonly items = this.cache.items;
  readonly loaded = this.cache.loaded;
  readonly selectedId = signal<number | null>(null);
  readonly query = signal('');
  readonly createOpen = signal(false);
  readonly voices = this.voiceService.items;
  readonly visible = computed(this.buildVisible.bind(this));
  readonly selected = computed(this.findSelected.bind(this));
  readonly total = computed(this.countAll.bind(this));

  constructor() {
    void this.cache.ensureLoaded();
    watchWorkspacePath(this.workspace.current, this.resetView.bind(this));
  }

  ensureLoaded(): Promise<void> {
    return Promise.all([this.cache.ensureLoaded(), this.voiceService.ensureLoaded()]).then(
      () => undefined,
    );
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

  forVoice(voiceId: number): PronunciationEntry[] {
    return entriesForVoice(this.items(), voiceId);
  }

  isDuplicate(draft: PronunciationDraft): boolean {
    return draftConflicts(this.items(), draft);
  }

  isVoiceDuplicate(draft: PronunciationDraft, voiceId: number): boolean {
    return voiceDraftConflicts(this.items(), draft, voiceId);
  }

  canCreate(draft: PronunciationDraft): boolean {
    return isDraftComplete(draft) && !this.isDuplicate(draft);
  }

  canCreateForVoice(draft: PronunciationDraft, voiceId: number): boolean {
    return isDraftComplete(draft) && !this.isVoiceDuplicate(draft, voiceId);
  }

  async create(draft: PronunciationDraft): Promise<boolean> {
    if (!this.canCreate(draft)) return false;
    try {
      const entry = await this.createEntry(draft);
      this.cache.prepend(entry);
      this.selectedId.set(entry.id);
      return true;
    } catch (error) {
      this.notifyFailure(error);
      return false;
    }
  }

  async createForVoice(voiceId: number, draft: PronunciationDraft): Promise<boolean> {
    if (!this.canCreateForVoice(draft, voiceId)) return false;
    try {
      this.cache.prepend(await this.createScoped(voiceId, draft));
      return true;
    } catch (error) {
      this.notifyFailure(error);
      return false;
    }
  }

  async update(id: number, patch: PronunciationPatch): Promise<void> {
    const current = entryById(this.items(), id);
    if (!current) return;
    this.cache.replace({ ...current, ...patch });
    try {
      this.cache.replace(await this.store.pronunciationUpdate(id, patch));
    } catch (error) {
      this.cache.replace(current);
      this.notifyFailure(error);
    }
  }

  toggleVoice(id: number, voiceId: number): Promise<void> {
    const entry = entryById(this.items(), id);
    return entry
      ? this.update(id, { voiceIds: toggledIds(entry.voiceIds, voiceId) })
      : Promise.resolve();
  }

  async remove(id: number): Promise<void> {
    await this.store.pronunciationDelete(id);
    this.cache.removeIds(new Set([id]));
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
      onConfirm: this.remove.bind(this, id),
    });
  }

  private createEntry(draft: PronunciationDraft): Promise<PronunciationEntry> {
    return this.store.pronunciationCreate({
      term: draft.term.trim(),
      pronunciation: draft.pronunciation.trim(),
      note: draft.note,
      caseSensitive: draft.caseSensitive,
    });
  }

  private async createScoped(
    voiceId: number,
    draft: PronunciationDraft,
  ): Promise<PronunciationEntry> {
    const created = await this.createEntry(draft);
    try {
      return await this.store.pronunciationUpdate(created.id, {
        scope: 'voices',
        voiceIds: [voiceId],
      });
    } catch (error) {
      await this.store.pronunciationDelete(created.id).catch(() => undefined);
      throw error;
    }
  }

  private notifyFailure(error: unknown): void {
    const key = libraryErrorKey(error) as LanguageKey;
    const message = this.languageService.translate(key, { detail: toLibraryError(error).detail });
    this.toasts.show(message, 'danger');
  }

  private resetView(): void {
    this.selectedId.set(null);
    this.query.set('');
    this.createOpen.set(false);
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
