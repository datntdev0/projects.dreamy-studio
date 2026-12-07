import { inject, Injectable, signal } from '@angular/core';

import { defaultTemplate, defaultTemplateId, interpolate } from './models/prompt.models';
import { PROMPT_FILE_FORMAT, PROMPT_FILE_VERSION } from './models/prompt.models';
import { PromptKindId, PromptTemplate, PromptTemplatesFile } from './models/prompt.models';
import { PromptValues, StoredPrompt } from './models/prompt.models';
import { PromptStoreService } from './prompt-store.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

const BODY_SAVE_DELAY_MS = 400;

function newTemplateId(): string {
  const random = Math.random().toString(36).slice(2, 6);
  return `custom-${Date.now().toString(36)}${random}`;
}

function toTemplate(stored: StoredPrompt): PromptTemplate {
  return { id: stored.id, kind: stored.kind, name: stored.name, body: stored.body, builtin: false };
}

function toStored(template: PromptTemplate): StoredPrompt {
  return { id: template.id, kind: template.kind, name: template.name, body: template.body };
}

@Injectable({ providedIn: 'root' })
export class PromptContextService {
  private readonly store = inject(PromptStoreService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly custom = signal<PromptTemplate[]>([]);
  private readonly active = signal<Partial<Record<PromptKindId, string>>>({});
  private loading: Promise<void> | null = null;
  private loadedPath: string | null = null;
  private generation = 0;
  private writes: Promise<void> = Promise.resolve();
  private bodyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    watchWorkspacePath(this.workspace.current, this.switchTo.bind(this));
  }

  ensureLoaded(): Promise<void> {
    const path = this.workspace.current()?.path ?? null;
    this.switchTo(path);
    if (path === null) {
      return Promise.resolve();
    }
    this.loading ??= this.load(this.generation);
    return this.loading;
  }

  templatesOf(kind: PromptKindId): PromptTemplate[] {
    return [defaultTemplate(kind), ...this.custom().filter((item) => item.kind === kind)];
  }

  templateById(kind: PromptKindId, id: string): PromptTemplate {
    return this.templatesOf(kind).find((item) => item.id === id) ?? defaultTemplate(kind);
  }

  activeId(kind: PromptKindId): string {
    const id = this.active()[kind] ?? defaultTemplateId(kind);
    return this.templateById(kind, id).id;
  }

  activeOf(kind: PromptKindId): PromptTemplate {
    return this.templateById(kind, this.activeId(kind));
  }

  render(kind: PromptKindId, values: PromptValues): string {
    return interpolate(this.activeOf(kind).body, values).trim();
  }

  setActive(kind: PromptKindId, id: string): void {
    this.active.update((active) => ({ ...active, [kind]: id }));
    this.persist();
  }

  duplicate(kind: PromptKindId, sourceId: string, name: string): string {
    const source = this.templateById(kind, sourceId);
    const id = newTemplateId();
    const copy: PromptTemplate = { id, kind, name, body: source.body, builtin: false };
    this.custom.update((items) => [...items, copy]);
    this.persist();
    return id;
  }

  rename(id: string, name: string): void {
    const clean = name.trim();
    if (clean) {
      this.updateCustom(id, (item) => ({ ...item, name: clean }));
      this.persist();
    }
  }

  updateBody(id: string, body: string): void {
    this.updateCustom(id, (item) => ({ ...item, body }));
    this.scheduleBodySave();
  }

  remove(id: string): void {
    this.custom.update((items) => items.filter((item) => item.id !== id));
    this.active.update((active) =>
      Object.fromEntries(Object.entries(active).filter(([, value]) => value !== id)),
    );
    this.persist();
  }

  private updateCustom(id: string, change: (item: PromptTemplate) => PromptTemplate): void {
    this.custom.update((items) => items.map((item) => (item.id === id ? change(item) : item)));
  }

  private switchTo(path: string | null): void {
    if (path === this.loadedPath) {
      return;
    }
    this.loadedPath = path;
    this.generation += 1;
    this.loading = null;
    this.cancelBodySave();
    this.custom.set([]);
    this.active.set({});
  }

  private async load(generation: number): Promise<void> {
    const file = await this.store.templatesGet();
    if (generation !== this.generation) {
      return;
    }
    this.custom.set((file?.templates ?? []).map(toTemplate));
    this.active.set(file?.active ?? {});
  }

  private scheduleBodySave(): void {
    this.cancelBodySave();
    this.bodyTimer = setTimeout(this.persist.bind(this), BODY_SAVE_DELAY_MS);
  }

  private cancelBodySave(): void {
    if (this.bodyTimer !== null) {
      clearTimeout(this.bodyTimer);
      this.bodyTimer = null;
    }
  }

  private persist(): void {
    this.cancelBodySave();
    this.writes = this.writes.then(this.write.bind(this, this.generation));
  }

  private async write(generation: number): Promise<void> {
    try {
      await this.ensureLoaded();
      if (generation === this.generation) {
        await this.store.templatesSave(this.snapshot());
      }
    } catch {
      return;
    }
  }

  private snapshot(): PromptTemplatesFile {
    return {
      format: PROMPT_FILE_FORMAT,
      version: PROMPT_FILE_VERSION,
      templates: this.custom().map(toStored),
      active: this.active(),
    };
  }
}
