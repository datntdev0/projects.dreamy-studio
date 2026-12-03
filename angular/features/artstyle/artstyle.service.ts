import { inject, Injectable, signal } from '@angular/core';
import { toProjectError } from '@features/project/project.rules';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { ArtGenerateRequest, ArtGenerateResult, ArtPreview } from './artstyle.models';
import { ArtRecipeKind, ArtRecipePatch, ArtStyle, ArtStylePatch } from './artstyle.models';
import { blankStyle, byName, copyRecipe, duplicateOf, findStyle, kindDef } from './artstyle.rules';
import { previewKey, recipeOf, uniqueName, withoutRecipe, withPatch } from './artstyle.rules';
import { withRecipe } from './artstyle.rules';

const SAVE_DELAY_MS = 400;

const IDLE_PREVIEW: ArtPreview = { state: 'idle', result: null, error: '' };

@Injectable({ providedIn: 'root' })
export class ArtStyleService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private loadedFor: string | null = null;

  readonly styles = signal<ArtStyle[]>([]);
  readonly loading = signal(false);
  readonly selectedId = signal<string | null>(null);
  readonly previews = signal<Record<string, ArtPreview>>({});

  async ensureLoaded(): Promise<void> {
    const path = this.workspace.current()?.path ?? '';
    if (this.loadedFor === path) {
      return;
    }
    this.loadedFor = path;
    await this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const styles = await this.ipc.invoke<ArtStyle[]>('art_style_list');
      this.styles.set(styles ?? []);
    } catch {
      this.notify('artstyle.error.load');
    } finally {
      this.loading.set(false);
    }
  }

  find(id: string | null): ArtStyle | null {
    return findStyle(this.styles(), id);
  }

  select(id: string | null): void {
    this.selectedId.set(id);
  }

  sorted(): ArtStyle[] {
    return [...this.styles()].sort(byName);
  }

  async create(): Promise<ArtStyle | null> {
    const name = uniqueName(this.styles(), this.language.translate('artstyle.new.name'));
    return this.insert(blankStyle(name, this.now()));
  }

  async duplicate(id: string): Promise<ArtStyle | null> {
    const source = this.find(id);
    if (!source) {
      return null;
    }
    const base = this.language.translate('artstyle.copy.name', { name: source.name });
    return this.insert(duplicateOf(source, uniqueName(this.styles(), base), this.now()));
  }

  patch(id: string, patch: ArtStylePatch): void {
    this.change(id, (style) => withPatch(style, patch));
  }

  patchRecipe(id: string, kind: ArtRecipeKind, patch: ArtRecipePatch): void {
    this.change(id, (style) => withRecipe(style, kind, patch));
  }

  copyRecipe(id: string, from: ArtRecipeKind, to: ArtRecipeKind): void {
    const style = this.find(id);
    const source = style ? recipeOf(style, from) : null;
    if (source) {
      this.change(id, (item) => withRecipe(item, to, copyRecipe(source, to)));
    }
  }

  clearRecipe(id: string, kind: ArtRecipeKind): void {
    this.change(id, (style) => withoutRecipe(style, kind));
  }

  async remove(id: string): Promise<boolean> {
    this.cancelSave(id);
    try {
      await this.ipc.invoke<void>('art_style_delete', { id });
    } catch {
      this.notify('artstyle.error.delete');
      return false;
    }
    this.styles.update((list) => list.filter((item) => item.id !== id));
    if (this.selectedId() === id) {
      this.selectedId.set(null);
    }
    return true;
  }

  async importFile(): Promise<ArtStyle | null> {
    try {
      const style = await this.ipc.invoke<ArtStyle | null>('art_style_import');
      if (style) {
        this.styles.update((list) => [...list, style]);
        this.toasts.show(
          this.language.translate('artstyle.import.done', { name: style.name }),
          'success',
        );
      }
      return style ?? null;
    } catch {
      this.notify('artstyle.error.import');
      return null;
    }
  }

  async exportStyle(id: string): Promise<void> {
    try {
      const path = await this.ipc.invoke<string | null>('art_style_export', { id });
      if (path) {
        this.toasts.show(this.language.translate('artstyle.export.done', { path }), 'success');
      }
    } catch {
      this.notify('artstyle.error.export');
    }
  }

  previewOf(id: string, kind: ArtRecipeKind): ArtPreview {
    return this.previews()[previewKey(id, kind)] ?? IDLE_PREVIEW;
  }

  async generate(request: ArtGenerateRequest): Promise<ArtGenerateResult> {
    await this.flush(request.styleId);
    return this.ipc.invoke<ArtGenerateResult>('art_style_generate', { request });
  }

  async preview(request: ArtGenerateRequest): Promise<void> {
    const key = previewKey(request.styleId, request.kind);
    this.setPreview(key, { state: 'running', result: null, error: '' });
    try {
      const result = await this.generate(request);
      this.setPreview(key, { state: 'done', result, error: '' });
    } catch (cause) {
      const error = toProjectError(cause).detail;
      this.setPreview(key, { state: 'error', result: null, error });
    }
  }

  variablesOf(kind: ArtRecipeKind): string[] {
    return kindDef(kind).variables;
  }

  private async insert(style: ArtStyle): Promise<ArtStyle | null> {
    try {
      const saved = await this.ipc.invoke<ArtStyle>('art_style_save', { style });
      const next = saved ?? style;
      this.styles.update((list) => [...list, next]);
      this.selectedId.set(next.id);
      return next;
    } catch {
      this.notify('artstyle.error.save');
      return null;
    }
  }

  private change(id: string, update: (style: ArtStyle) => ArtStyle): void {
    const at = this.now();
    this.styles.update((list) =>
      list.map((item) =>
        item.id === id && item.source === 'custom' ? { ...update(item), updatedAt: at } : item,
      ),
    );
    this.scheduleSave(id);
  }

  private scheduleSave(id: string): void {
    this.cancelSave(id);
    this.timers.set(id, setTimeout(this.persist.bind(this, id), SAVE_DELAY_MS));
  }

  private cancelSave(id: string): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
  }

  private async flush(id: string): Promise<void> {
    if (this.timers.has(id)) {
      this.cancelSave(id);
      await this.persist(id);
    }
  }

  private async persist(id: string): Promise<void> {
    this.timers.delete(id);
    const style = this.find(id);
    if (!style) {
      return;
    }
    try {
      await this.ipc.invoke<ArtStyle>('art_style_save', { style });
    } catch {
      this.notify('artstyle.error.save');
    }
  }

  private setPreview(key: string, preview: ArtPreview): void {
    this.previews.update((map) => ({ ...map, [key]: preview }));
  }

  private notify(key: LanguageKey): void {
    this.toasts.show(this.language.translate(key), 'danger');
  }

  private now(): string {
    return new Date().toISOString();
  }
}
