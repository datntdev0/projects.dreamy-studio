import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { SettingsDialogsService } from '@features/settings/settings.dialogs.service';
import { IntegrationContextService } from '@services/integration-context.service';
import { ChapterRow, displayName, NovelSummary, TargetLang } from '@services/models/novel.models';
import { toNovelError } from '@services/models/novel.models';
import { targetsOf } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldChecked } from '@shared/utils/dom';
import { formatCount } from '@shared/utils/format';

import { NovelModeOption } from '../_components/mode-option.component';
import { AnalyzeProvider, NovelProviderStatus } from '../_components/provider-status.component';
import { NovelRangeFields } from '../_components/range-fields.component';
import { NovelDialogsService } from '../novel.dialogs.service';
import { buildFeatureProvider } from '../novel.provider';
import { langPickerOptions } from '../novel.rules';
import { NovelService } from '../novel.service';
import { TranslateMode, TranslateSummary } from '../novel.translation.models';
import { planTranslation, rangeText } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';

const MODES: TranslateMode[] = ['missing', 'range', 'all'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-translate-dialog',
  // prettier-ignore
  imports: [Button, Icon, Picker, CoreModule, NovelModeOption, NovelProviderStatus, NovelRangeFields],
  templateUrl: './translate.dialog.html',
  host: { 'data-testid': 'novel-translation-run-dialog' },
})
export class NovelTranslateDialog {
  private readonly novels = inject(NovelService);
  private readonly dialogs = inject(NovelDialogsService);
  private readonly translation = inject(NovelTranslationService);
  private readonly integration = inject(IntegrationContextService);
  private readonly settingsDialog = inject(SettingsDialogsService);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);

  readonly modes = MODES;
  readonly count = formatCount;
  readonly mode = signal<TranslateMode>('missing');
  readonly from = signal(1);
  readonly to = signal(1);
  readonly overwrite = signal(false);
  readonly picked = signal<TargetLang | null>(null);
  readonly busy = signal(false);

  readonly request = this.dialogs.translate;
  readonly open = computed(this.buildOpen.bind(this));
  readonly novel = computed(this.findNovel.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly firstSeq = computed(this.buildFirstSeq.bind(this));
  readonly lastSeq = computed(this.buildLastSeq.bind(this));
  readonly targets = computed(this.buildTargets.bind(this));
  readonly target = computed(this.buildTarget.bind(this));
  readonly targetOptions = computed(this.buildTargetOptions.bind(this));
  readonly summary = computed(this.buildSummary.bind(this));
  readonly words = computed(this.buildWords.bind(this));
  readonly provider = computed(this.buildProvider.bind(this));
  readonly canStart = computed(this.buildCanStart.bind(this));
  readonly effectiveOverwrite = computed(this.buildOverwrite.bind(this));

  constructor() {
    effect(this.resetOnOpen.bind(this));
    effect(this.loadTranslation.bind(this));
  }

  nameOf(novel: NovelSummary): string {
    return displayName(novel);
  }

  modeKey(mode: TranslateMode): LanguageKey {
    return `novel.translation.run.mode.${mode}`;
  }

  rangeOf(seqs: number[]): string {
    return rangeText(seqs);
  }

  close(): void {
    this.dialogs.closeTranslate();
  }

  onMode(mode: TranslateMode): void {
    this.mode.set(mode);
  }

  onFrom(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = this.clampSeq(input.value, this.from());
    input.value = String(value);
    this.mode.set('range');
    this.from.set(value);
    this.to.set(Math.max(this.to(), value));
  }

  onTo(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = this.clampSeq(input.value, this.to());
    input.value = String(value);
    this.mode.set('range');
    this.to.set(value);
    this.from.set(Math.min(this.from(), value));
  }

  onOverwrite(event: Event): void {
    this.overwrite.set(fieldChecked(event));
  }

  onTarget(target: string): void {
    this.picked.set(target as TargetLang);
  }

  openSettings(): void {
    this.close();
    this.settingsDialog.openDialog('agents');
  }

  async start(): Promise<void> {
    const request = this.request();
    if (!request || this.busy() || !this.canStart()) {
      return;
    }
    this.busy.set(true);
    const summary = this.summary();
    try {
      await this.translation.translate(request.novelId, summary.runIds, this.target());
      this.close();
      this.toasts.show(
        this.languageService.translate('novel.translation.run.started', {
          count: summary.run.length,
        }),
      );
    } catch (cause) {
      this.toasts.show(
        this.languageService.translate('novel.error.generic', {
          detail: toNovelError(cause).detail,
        }),
        'danger',
      );
    } finally {
      this.busy.set(false);
    }
  }

  private buildOpen(): boolean {
    return this.request() !== null;
  }

  private findNovel(): NovelSummary | null {
    const request = this.request();
    return request ? (this.novels.novelById(request.novelId) ?? null) : null;
  }

  private buildChapters(): ChapterRow[] {
    const request = this.request();
    return request ? this.novels.chaptersOf(request.novelId) : [];
  }

  private buildTargets(): TargetLang[] {
    return targetsOf(this.novel()?.lang);
  }

  private buildTargetOptions(): PickerOption[] {
    return langPickerOptions(this.targets(), this.languageService);
  }

  private buildTarget(): TargetLang {
    const wanted = this.picked();
    return wanted !== null && this.targets().includes(wanted)
      ? wanted
      : (this.targets()[0] ?? 'VI');
  }

  private buildFirstSeq(): number {
    const rows = this.chapters();
    return rows.length > 0 ? rows[0].seq : 1;
  }

  private buildLastSeq(): number {
    const rows = this.chapters();
    return rows.length > 0 ? rows[rows.length - 1].seq : 1;
  }

  private clampSeq(raw: string, fallback: number): number {
    const value = Math.round(Number(raw));
    if (raw.trim() === '' || !Number.isFinite(value)) {
      return fallback;
    }
    return Math.min(Math.max(value, this.firstSeq()), this.lastSeq());
  }

  private buildOverwrite(): boolean {
    return this.mode() !== 'missing' && this.overwrite();
  }

  private buildSummary(): TranslateSummary {
    const request = this.request();
    if (!request) {
      return planTranslation([], {}, [], { mode: 'missing', from: 1, to: 1, overwrite: false });
    }
    const target = this.target();
    const translated = this.translation.of(request.novelId, target).chapters;
    const busy = [
      ...this.translation.queuedOf(request.novelId, target),
      ...Object.keys(this.translation.progressOf(request.novelId, target)),
    ];
    return planTranslation(this.chapters(), translated, busy, {
      mode: this.mode(),
      from: this.from(),
      to: this.to(),
      overwrite: this.overwrite(),
    });
  }

  private buildWords(): number {
    const run = new Set(this.summary().run);
    return this.chapters()
      .filter((row) => run.has(row.seq))
      .reduce((sum, row) => sum + row.wordCount, 0);
  }

  private buildProvider(): AnalyzeProvider {
    return buildFeatureProvider(this.integration, 'translation');
  }

  private buildCanStart(): boolean {
    return this.summary().run.length > 0 && this.provider().state === 'ready';
  }

  private resetOnOpen(): void {
    const request = this.request();
    if (request) {
      untracked(this.applyPreset.bind(this));
    }
  }

  private applyPreset(): void {
    const request = this.request();
    if (!request) {
      return;
    }
    const rows = this.novels.chaptersOf(request.novelId);
    const preset = request.preset;
    const target = this.translation.targetOf(request.novelId);
    const translated = this.translation.of(request.novelId, target).chapters;
    const missing = rows.filter((row) => translated[row.id] === undefined).map((row) => row.seq);
    const last = rows.length > 0 ? rows[rows.length - 1].seq : 1;
    this.mode.set(preset.mode ?? (missing.length > 0 ? 'missing' : 'range'));
    this.from.set(preset.from ?? missing[0] ?? 1);
    this.to.set(preset.to ?? last);
    this.overwrite.set(preset.overwrite ?? false);
    this.picked.set(target);
    this.busy.set(false);
  }

  private loadTranslation(): void {
    const request = this.request();
    const target = this.target();
    if (request) {
      untracked(this.ensureTranslation.bind(this, request.novelId, target));
    }
  }

  private ensureTranslation(novelId: number, target: TargetLang): void {
    void this.translation.ensure(novelId, target);
  }
}
