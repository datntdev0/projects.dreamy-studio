import { inject, Injectable, signal } from '@angular/core';
import { toProjectError } from '@services/models/project.models';
import { StorybookBeat, StorybookChapter } from '@services/models/storybook.models';
import { StorybookImageEngine } from '@services/models/storybook.models';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { StorybookStoreService } from '@services/production-storybook-store.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { StorybookGeneration } from './storybook.models';
import { beatKey } from './storybook.rules';

const DEFAULT_ENGINE: StorybookImageEngine = 'codex';

@Injectable({ providedIn: 'root' })
export class StorybookGenerationService {
  private readonly context = inject(StorybookContextService);
  private readonly store = inject(StorybookStoreService);
  private readonly toasts = inject(ToastService);
  private readonly language = inject(LanguageService);
  private readonly working = signal<Record<string, true>>({});

  generationOf(projectId: number, chapterId: string | null): StorybookGeneration {
    const prefix = `${projectId}:${chapterId ?? ''}:`;
    const busy = Object.keys(this.working())
      .filter((key) => key.startsWith(prefix))
      .map((key) => Number(key.slice(prefix.length)));
    return { busy };
  }

  async render(projectId: number, chapterId: string, beat: StorybookBeat): Promise<boolean> {
    const request = this.store.storybookRender.bind(this.store, projectId, chapterId, beat.no);
    return this.run(projectId, chapterId, beat.no, 'storybook.toast.renderFailed', () =>
      request(DEFAULT_ENGINE),
    );
  }

  async importFile(projectId: number, chapterId: string, beat: StorybookBeat): Promise<void> {
    const path = await this.store.storybookPick();
    if (path) {
      const request = this.store.storybookImport.bind(this.store, projectId, chapterId, beat.no);
      await this.run(projectId, chapterId, beat.no, 'storybook.toast.importFailed', () =>
        request(path),
      );
    }
  }

  async clear(projectId: number, chapterId: string, beat: StorybookBeat): Promise<void> {
    const request = this.store.storybookClear.bind(this.store, projectId, chapterId, beat.no);
    await this.run(projectId, chapterId, beat.no, 'storybook.toast.clearFailed', request);
  }

  private async run(
    projectId: number,
    chapterId: string,
    beatNo: number,
    failure: LanguageKey,
    request: () => Promise<StorybookChapter>,
  ): Promise<boolean> {
    const key = beatKey(projectId, chapterId, beatNo);
    this.working.update((working) => ({ ...working, [key]: true }));
    try {
      this.context.replaceChapter(projectId, await request());
      return true;
    } catch (cause) {
      this.fail(failure, cause);
      return false;
    } finally {
      this.working.update(({ [key]: _done, ...rest }) => rest);
    }
  }

  private fail(key: LanguageKey, cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(`${this.language.translate(key)} ${detail}`.trim(), 'danger');
  }
}
