import { inject, Injectable, signal } from '@angular/core';
import { LanguageService } from '@shared/language/language.service';

import { BuiltinStyleDef, builtinStyleLabelKey, BuiltinStyles } from './models/prompt.models';
import { defaultTemplate, defaultTemplateId, interpolate } from './models/prompt.models';
import { PROMPT_FILE_FORMAT, PROMPT_FILE_VERSION } from './models/prompt.models';
import { PromptDefault, PromptKindId, PromptStyle, PromptTemplate } from './models/prompt.models';
import { PromptTemplatesFile, PromptValues, StoredPrompt } from './models/prompt.models';
import { StoredStyle, styleValues } from './models/prompt.models';
import { PromptStoreService } from './prompt-store.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

const BODY_SAVE_DELAY_MS = 400;

export interface PromptStylePatch {
  text?: string;
  avoid?: string;
}

function newId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${Date.now().toString(36)}${random}`;
}

function toTemplate(stored: StoredPrompt): PromptTemplate {
  return { id: stored.id, kind: stored.kind, name: stored.name, body: stored.body, builtin: false };
}

function toStored(template: PromptTemplate): StoredPrompt {
  return { id: template.id, kind: template.kind, name: template.name, body: template.body };
}

function toDefaultEntry(item: PromptDefault): [PromptKindId, string] {
  return [item.kind, item.body];
}

function toStyle(stored: StoredStyle): PromptStyle {
  return { ...stored, builtin: false };
}

function toStoredStyle(style: PromptStyle): StoredStyle {
  return { id: style.id, name: style.name, text: style.text, avoid: style.avoid };
}

@Injectable({ providedIn: 'root' })
export class PromptContextService {
  private readonly store = inject(PromptStoreService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly language = inject(LanguageService);
  private readonly custom = signal<PromptTemplate[]>([]);
  private readonly customStyles = signal<PromptStyle[]>([]);
  private readonly active = signal<Partial<Record<PromptKindId, string>>>({});
  private readonly defaults = signal<Partial<Record<PromptKindId, string>>>({});
  private readonly builtinStyles = signal<BuiltinStyleDef[]>([]);
  private readonly builtinDefaultId = signal('');
  private defaultsLoading: Promise<void> | null = null;
  private stylesLoading: Promise<void> | null = null;
  private loading: Promise<void> | null = null;
  private loadedPath: string | null = null;
  private generation = 0;
  private writes: Promise<void> = Promise.resolve();
  private bodyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    watchWorkspacePath(this.workspace.current, this.switchTo.bind(this));
  }

  async ensureLoaded(): Promise<void> {
    const path = this.workspace.current()?.path ?? null;
    this.switchTo(path);
    this.defaultsLoading ??= this.loadDefaults();
    this.stylesLoading ??= this.loadBuiltinStyles();
    if (path !== null) {
      this.loading ??= this.load(this.generation);
    }
    await Promise.all([this.defaultsLoading, this.stylesLoading, this.loading]);
  }

  templatesOf(kind: PromptKindId): PromptTemplate[] {
    return [this.defaultOf(kind), ...this.custom().filter((item) => item.kind === kind)];
  }

  templateById(kind: PromptKindId, id: string): PromptTemplate {
    return this.templatesOf(kind).find((item) => item.id === id) ?? this.defaultOf(kind);
  }

  activeId(kind: PromptKindId): string {
    const id = this.active()[kind] ?? defaultTemplateId(kind);
    return this.templateById(kind, id).id;
  }

  activeOf(kind: PromptKindId): PromptTemplate {
    return this.templateById(kind, this.activeId(kind));
  }

  styles(): PromptStyle[] {
    this.language.language();
    return [...this.builtinStyles().map(this.builtinStyle.bind(this)), ...this.customStyles()];
  }

  defaultStyleId(): string {
    return this.builtinDefaultId();
  }

  styleById(id: string): PromptStyle {
    const styles = this.styles();
    const fallback = styles.find((item) => item.id === this.builtinDefaultId()) ?? styles[0];
    return styles.find((item) => item.id === id) ?? fallback ?? this.blankStyle();
  }

  styleValuesOf(styleId: string): PromptValues {
    return styleValues(this.styleById(styleId));
  }

  render(kind: PromptKindId, values: PromptValues): string {
    return interpolate(this.activeOf(kind).body, values).trim();
  }

  duplicateStyle(sourceId: string, name: string): string {
    const source = this.styleById(sourceId);
    const id = newId('style');
    const copy: PromptStyle = { id, name, text: source.text, avoid: source.avoid, builtin: false };
    this.customStyles.update((items) => [...items, copy]);
    this.persist();
    return id;
  }

  renameStyle(id: string, name: string): void {
    const clean = name.trim();
    if (clean) {
      this.updateCustomStyle(id, (item) => ({ ...item, name: clean }));
      this.persist();
    }
  }

  updateStyle(id: string, patch: PromptStylePatch): void {
    this.updateCustomStyle(id, (item) => ({ ...item, ...patch }));
    this.scheduleBodySave();
  }

  removeStyle(id: string): void {
    this.customStyles.update((items) => items.filter((item) => item.id !== id));
    this.persist();
  }

  setActive(kind: PromptKindId, id: string): void {
    this.active.update((active) => ({ ...active, [kind]: id }));
    this.persist();
  }

  duplicate(kind: PromptKindId, sourceId: string, name: string): string {
    const source = this.templateById(kind, sourceId);
    const id = newId('custom');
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

  private updateCustomStyle(id: string, change: (item: PromptStyle) => PromptStyle): void {
    this.customStyles.update((items) =>
      items.map((item) => (item.id === id ? change(item) : item)),
    );
  }

  private defaultOf(kind: PromptKindId): PromptTemplate {
    return defaultTemplate(kind, this.defaults()[kind] ?? '');
  }

  private async loadDefaults(): Promise<void> {
    try {
      const defaults = await this.store.defaultsGet();
      this.defaults.set(Object.fromEntries(defaults.map(toDefaultEntry)));
    } catch (cause) {
      this.defaultsLoading = null;
      throw cause;
    }
  }

  private async loadBuiltinStyles(): Promise<void> {
    try {
      const loaded = await this.store.stylesGet();
      this.applyBuiltinStyles(loaded);
    } catch (cause) {
      this.stylesLoading = null;
      throw cause;
    }
  }

  private applyBuiltinStyles(loaded: BuiltinStyles): void {
    this.builtinStyles.set(loaded.styles);
    this.builtinDefaultId.set(loaded.defaultId);
  }

  private blankStyle(): PromptStyle {
    return { id: '', name: '', text: '', avoid: '', builtin: true };
  }

  private builtinStyle(def: BuiltinStyleDef): PromptStyle {
    const name = this.language.translate(builtinStyleLabelKey(def.id));
    return { id: def.id, name, text: def.text, avoid: def.avoid, builtin: true };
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
    this.customStyles.set([]);
  }

  private async load(generation: number): Promise<void> {
    const file = await this.store.templatesGet();
    if (generation !== this.generation) {
      return;
    }
    this.custom.set((file?.templates ?? []).map(toTemplate));
    this.active.set(file?.active ?? {});
    this.customStyles.set((file?.styles ?? []).map(toStyle));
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
      styles: this.customStyles().map(toStoredStyle),
    };
  }
}
