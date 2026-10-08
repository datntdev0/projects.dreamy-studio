import { inject, Injectable, signal } from '@angular/core';
import { defaultVersion, defaultVersionId, SkillDefault } from '@services/models/skill.models';
import { SkillId, SkillVersion, SkillVersionPatch } from '@services/models/skill.models';
import { SkillVersionsFile, StoredSkillVersion } from '@services/models/skill.models';
import { SkillStoreService } from '@services/skill-store.service';
import { ipcErrorMessage } from '@shared/desktop/desktop-ipc-error';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

const BODY_SAVE_DELAY_MS = 400;

function newId(): string {
  const random = Math.random().toString(36).slice(2, 6);
  return `skill-${Date.now().toString(36)}${random}`;
}

function toVersion(stored: StoredSkillVersion): SkillVersion {
  return { ...stored, builtin: false };
}

function toStored(version: SkillVersion): StoredSkillVersion {
  const { id, skill, name, description, content } = version;
  return { id, skill, name, description, content };
}

function toDefaultEntry(item: SkillDefault): [SkillId, SkillDefault] {
  return [item.skill, item];
}

@Injectable({ providedIn: 'root' })
export class SkillsService {
  private readonly store = inject(SkillStoreService);
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly defaults = signal<Partial<Record<SkillId, SkillDefault>>>({});
  private readonly custom = signal<SkillVersion[]>([]);
  private readonly active = signal<Partial<Record<SkillId, string>>>({});
  private loading: Promise<void> | null = null;
  private loaded = false;
  private writes: Promise<void> = Promise.resolve();
  private bodyTimer: ReturnType<typeof setTimeout> | null = null;

  async ensureLoaded(): Promise<void> {
    this.loading ??= this.load();
    await this.loading;
  }

  versionsOf(skill: SkillId): SkillVersion[] {
    return [this.defaultOf(skill), ...this.custom().filter((item) => item.skill === skill)];
  }

  versionById(skill: SkillId, id: string): SkillVersion {
    return this.versionsOf(skill).find((item) => item.id === id) ?? this.defaultOf(skill);
  }

  activeId(skill: SkillId): string {
    return this.versionById(skill, this.active()[skill] ?? defaultVersionId(skill)).id;
  }

  setActive(skill: SkillId, id: string): void {
    this.active.update((active) => ({ ...active, [skill]: id }));
    this.persist();
  }

  duplicate(skill: SkillId, sourceId: string, name: string): string {
    const source = this.versionById(skill, sourceId);
    const id = newId();
    this.custom.update((items) => [...items, { ...source, id, name, builtin: false }]);
    this.persist();
    return id;
  }

  rename(id: string, name: string): void {
    const clean = name.trim();
    if (clean) {
      this.updateCustom(id, { name: clean });
      this.persist();
    }
  }

  update(id: string, patch: SkillVersionPatch): void {
    this.updateCustom(id, patch);
    this.scheduleBodySave();
  }

  remove(id: string): void {
    this.custom.update((items) => items.filter((item) => item.id !== id));
    this.active.update((active) =>
      Object.fromEntries(Object.entries(active).filter(([, value]) => value !== id)),
    );
    this.persist();
  }

  private defaultOf(skill: SkillId): SkillVersion {
    const name = this.language.translate('common.default');
    return defaultVersion(skill, name, this.defaults()[skill]);
  }

  private updateCustom(id: string, patch: Partial<SkillVersion>): void {
    this.custom.update((items) =>
      items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  private async load(): Promise<void> {
    try {
      const [defaults, file] = await Promise.all([
        this.store.defaultsGet(),
        this.store.versionsGet(),
      ]);
      this.defaults.set(Object.fromEntries(defaults.map(toDefaultEntry)));
      this.custom.set(file.versions.map(toVersion));
      this.active.set(file.active);
      this.loaded = true;
    } catch {
      this.loading = null;
      this.toasts.show(this.language.translate('settings.skills.loadFailed'), 'danger');
    }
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
    this.writes = this.writes.then(this.write.bind(this));
  }

  private async write(): Promise<void> {
    if (!this.loaded) {
      return;
    }
    try {
      await this.store.versionsSave(this.snapshot());
    } catch (error) {
      const fallback = this.language.translate('settings.general.saveFailed');
      this.toasts.show(ipcErrorMessage(error) ?? fallback, 'danger');
    }
  }

  private snapshot(): SkillVersionsFile {
    return { versions: this.custom().map(toStored), active: this.active() };
  }
}
