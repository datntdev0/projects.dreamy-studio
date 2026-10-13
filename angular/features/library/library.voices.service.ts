import { computed, inject, Injectable, signal } from '@angular/core';
import { BackendContextService } from '@services/backend-context.service';
import { IntegrationContextService } from '@services/integration-context.service';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryStoreService } from '@services/library-store.service';
import { toLibraryError } from '@services/models/library.models';
import { LibraryVoice, VoiceInput, VoicePatch } from '@services/models/library.models';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { fileNameOf, libraryErrorKey } from './library.rules';
import { LibraryService } from './library.service';
import { VoiceEngine } from './library.voices.models';
import { VoiceReferenceFile, VoicesMode } from './library.voices.models';
import { LibraryVoicePlayer } from './library.voices.player';
import { buildVoiceEngines, engineName, engineReady, filterVoices } from './library.voices.rules';
import { voiceById } from './library.voices.rules';

function requireVoice(voice: LibraryVoice | null | undefined): LibraryVoice {
  if (!voice) throw new Error('voice_unavailable');
  return voice;
}

function isDeleted(deleted: Set<number>, id: number | null): boolean {
  return id !== null && deleted.has(id);
}

function touchesTaxonomy(patch: VoicePatch): boolean {
  return patch.tags !== undefined || patch.collectionId !== undefined;
}

@Injectable({ providedIn: 'root' })
export class LibraryVoiceService {
  private readonly store = inject(LibraryStoreService);
  private readonly context = inject(LibraryContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly library = inject(LibraryService);
  private readonly backend = inject(BackendContextService);
  private readonly integration = inject(IntegrationContextService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly player = inject(LibraryVoicePlayer);
  private readonly cache = this.context.voices;
  private previewToken = 0;

  readonly items = this.cache.items;
  readonly loaded = this.cache.loaded;
  readonly loading = this.cache.loading;
  readonly selectedId = signal<number | null>(null);
  readonly playingId = signal<number | null>(null);
  readonly preparingId = signal<number | null>(null);
  readonly query = signal('');
  readonly mode = signal<VoicesMode>('voices');
  readonly engines = computed(this.buildEngines.bind(this));
  readonly selected = computed(this.findSelected.bind(this));
  readonly visible = computed(this.buildVisible.bind(this));

  constructor() {
    void this.cache.ensureLoaded();
    watchWorkspacePath(this.workspace.current, this.resetView.bind(this));
  }

  ensureLoaded(): Promise<void> {
    return this.cache.ensureLoaded();
  }

  load(): Promise<void> {
    return this.cache.load();
  }

  select(id: number | null): void {
    this.selectedId.set(id);
  }

  engineName(voice: LibraryVoice): string {
    return engineName(this.engines(), voice.engine);
  }

  isReady(voice: LibraryVoice): boolean {
    return engineReady(this.engines(), voice.engine);
  }

  async create(input: VoiceInput): Promise<LibraryVoice> {
    const voice = requireVoice(await this.store.voiceCreate(input));
    this.cache.prepend(voice);
    return voice;
  }

  async pickReferenceFile(): Promise<VoiceReferenceFile | null> {
    try {
      const path = (await this.store.pick('sound'))?.[0];
      if (!path) return null;
      const check = (await this.store.inspect('sound', [path]))?.[0];
      if (check?.status === 'error') return null;
      return { path, name: check?.name ?? fileNameOf(path), size: check?.size ?? null };
    } catch {
      return null;
    }
  }

  async update(id: number, patch: VoicePatch): Promise<LibraryVoice> {
    const voice = requireVoice(await this.store.voiceUpdate(id, patch));
    this.cache.replace(voice);
    if (touchesTaxonomy(patch)) await this.library.refreshTaxonomy();
    return voice;
  }

  async remove(ids: number | number[]): Promise<number> {
    const list = Array.isArray(ids) ? ids : [ids];
    const count = await this.store.remove('voice', list);
    const deleted = new Set(list);
    this.cache.removeIds(deleted);
    this.context.pronunciations.reloadIfLoaded();
    if (this.selectedId() !== null && deleted.has(this.selectedId() as number)) {
      this.selectedId.set(null);
    }
    if ([this.playingId(), this.preparingId()].some(isDeleted.bind(null, deleted))) {
      this.stopPreview();
    }
    await this.library.refreshTaxonomy();
    return count ?? list.length;
  }

  isPreviewActive(id: number): boolean {
    return this.playingId() === id || this.preparingId() === id;
  }

  async togglePreview(id: number): Promise<void> {
    const voice = voiceById(this.items(), id);
    const wasActive = this.isPreviewActive(id);
    this.stopPreview();
    if (!voice || wasActive) return;
    const token = this.previewToken;
    this.preparingId.set(id);
    try {
      const data = await this.store.voicePreview(id);
      if (token !== this.previewToken) return;
      this.preparingId.set(null);
      this.playingId.set(id);
      await this.player.play(data, this.endPreview.bind(this, token));
    } catch (error) {
      if (token !== this.previewToken) return;
      this.stopPreview();
      this.toasts.show(this.previewErrorText(error), 'danger');
    }
  }

  private endPreview(token: number): void {
    if (token === this.previewToken) this.stopPreview();
  }

  private previewErrorText(error: unknown): string {
    const key = libraryErrorKey(error) as LanguageKey;
    return this.languageService.translate(key, { detail: toLibraryError(error).detail });
  }

  stopPreview(): void {
    this.previewToken += 1;
    this.player.stop();
    this.preparingId.set(null);
    this.playingId.set(null);
  }

  private resetView(): void {
    this.stopPreview();
    this.selectedId.set(null);
    this.query.set('');
    this.mode.set('voices');
  }

  private buildEngines(): VoiceEngine[] {
    return buildVoiceEngines(this.backend.activeModels(), this.integration.cloudAccounts());
  }

  private findSelected(): LibraryVoice | null {
    const id = this.selectedId();
    return id === null ? null : voiceById(this.items(), id);
  }

  private buildVisible(): LibraryVoice[] {
    return filterVoices(this.items(), {
      query: this.query(),
      collection: this.library.filterCollection(),
      tags: this.library.filterTags(),
    });
  }
}
