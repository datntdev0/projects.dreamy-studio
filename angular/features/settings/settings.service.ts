import { inject, Injectable, signal } from '@angular/core';
import { clampLimit, DEFAULT_KEY_STORE } from '@services/models/settings.models';
import { DEFAULT_MAX_PIPELINES, DEFAULT_MAX_TASKS } from '@services/models/settings.models';
import { GeneralSettings, KeyStoreView, LayoutSettings } from '@services/models/settings.models';
import { MAX_PIPELINES_LIMIT, MAX_TASKS_LIMIT } from '@services/models/settings.models';
import { SettingsFolderTarget } from '@services/models/settings.models';
import { SettingsStoreService } from '@services/settings-store.service';
import { Language } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { Theme } from '@shared/theme/theme.models';
import { ThemeService } from '@shared/theme/theme.service';
import { ToastService } from '@shared/toast/toast.service';

import { BackendService } from './backend.service';
import { CloudService } from './cloud.service';
import { LlmService } from './llm.service';
import { RemoteBackendService } from './remote.service';

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly store = inject(SettingsStoreService);
  private readonly languageService = inject(LanguageService);
  private readonly themes = inject(ThemeService);
  private readonly toasts = inject(ToastService);
  private readonly llm = inject(LlmService);
  private readonly backend = inject(BackendService);
  private readonly remote = inject(RemoteBackendService);
  private readonly cloud = inject(CloudService);

  readonly dataDir = signal('');
  readonly file = signal('');
  readonly layout = signal<LayoutSettings>({});
  readonly keyStore = signal<KeyStoreView>(DEFAULT_KEY_STORE);
  readonly maxPipelines = signal(DEFAULT_MAX_PIPELINES);
  readonly maxTasks = signal(DEFAULT_MAX_TASKS);

  async load(): Promise<void> {
    await this.store.whenWritten();
    await Promise.all([
      this.loadGeneral(),
      this.llm.load(),
      this.backend.load(),
      this.remote.load(),
      this.cloud.load(),
    ]);
  }

  private async loadGeneral(): Promise<void> {
    try {
      const view = await this.store.get();
      this.dataDir.set(view.dataDir);
      this.file.set(view.file);
      this.layout.set(view.layout ?? {});
      this.keyStore.set(view.keyStore ?? DEFAULT_KEY_STORE);
      this.applyGeneral(view.general);
      await this.syncBackground();
    } catch {
      return;
    }
  }

  setLanguage(language: Language): void {
    this.languageService.setLanguage(language);
    this.persistGeneral();
  }

  setTheme(theme: Theme): void {
    this.themes.setTheme(theme);
    this.persistGeneral();
  }

  setMaxPipelines(value: number): void {
    this.maxPipelines.set(clampLimit(value, MAX_PIPELINES_LIMIT, DEFAULT_MAX_PIPELINES));
    this.persistGeneral();
  }

  setMaxTasks(value: number): void {
    this.maxTasks.set(clampLimit(value, MAX_TASKS_LIMIT, DEFAULT_MAX_TASKS));
    this.persistGeneral();
  }

  saveLayout(layout: LayoutSettings): void {
    this.layout.set(layout);
    void this.writeLayout(layout);
  }

  async openFolder(target: SettingsFolderTarget): Promise<void> {
    try {
      await this.store.openFolder(target);
    } catch {
      this.toasts.show(this.languageService.translate('settings.general.openFailed'), 'danger');
    }
  }

  private applyGeneral(general: GeneralSettings): void {
    if (general.language) {
      this.languageService.setLanguage(general.language);
    }
    if (general.theme) {
      this.themes.setTheme(general.theme);
    }
    this.maxPipelines.set(
      clampLimit(general.pipelines?.maxPipelines, MAX_PIPELINES_LIMIT, DEFAULT_MAX_PIPELINES),
    );
    this.maxTasks.set(clampLimit(general.pipelines?.maxTasks, MAX_TASKS_LIMIT, DEFAULT_MAX_TASKS));
  }

  private async syncBackground(): Promise<void> {
    try {
      await this.store.setWindowBackground(this.themes.theme());
    } catch {
      return;
    }
  }

  private persistGeneral(): void {
    void this.syncBackground();
    void this.writeGeneral();
  }

  private async writeLayout(layout: LayoutSettings): Promise<void> {
    try {
      await this.store.saveLayout(layout);
    } catch {
      return;
    }
  }

  private async writeGeneral(): Promise<void> {
    try {
      await this.store.saveGeneral(this.currentGeneral());
    } catch {
      this.toasts.show(this.languageService.translate('settings.general.saveFailed'), 'danger');
    }
  }

  private currentGeneral(): GeneralSettings {
    return {
      language: this.languageService.language(),
      theme: this.themes.theme(),
      pipelines: { maxPipelines: this.maxPipelines(), maxTasks: this.maxTasks() },
    };
  }
}
