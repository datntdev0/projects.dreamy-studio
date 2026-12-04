import { computed, inject, Injectable, signal } from '@angular/core';
import { LibraryVoiceService } from '@features/library/library.voices.service';
import { IntegrationContextService } from '@services/integration-context.service';
import { LibraryContextService } from '@services/library-context.service';
import { Audiobook, AudiobookMode, AudiobookView } from '@services/models/audiobook.models';
import { AudioRecord, AudioStart, MixField } from '@services/models/audiobook.models';
import { PipelineEvent, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { trackPipeline, withoutPipeline, withStarted } from '@services/models/pipeline.models';
import { toProjectError } from '@services/models/project.models';
import { CastAddResult, findBlock, findUnit, ScriptUnit } from '@services/models/scripting.models';
import { PipelineContextService } from '@services/pipeline-context.service';
import { PipelineStoreService } from '@services/pipeline-store.service';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import {
  AudiobookCommit,
  AudiobookContextService,
} from '@services/production-audiobook-context.service';
import { AudiobookStoreService } from '@services/production-audiobook-store.service';
import { ProjectContextService } from '@services/project-context.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastTone } from '@shared/toast/toast.models';
import { ToastService } from '@shared/toast/toast.service';

import { buildContext } from './audiobook.context';
import * as edit from './audiobook.edit';
import { AUDIO_KIND, audioJobsOf, audioStartOf, generateChaptersOf } from './audiobook.generate';
import { generatePlanOf, pipelineUnits, segmentRequestOf } from './audiobook.generate';
import { AudiobookContext, AudiobookMessage, AudioEnv, GenerateChapter } from './audiobook.models';
import { GeneratePlan, GenerationJob, RegenerateResult, StaleReason } from './audiobook.models';
import { VoiceAvailability, VoiceIssue } from './audiobook.models';
import { blockersOf, isInProgress, REASON_KEYS } from './audiobook.rules';

function sameJob(left: GenerationJob, right: GenerationJob): boolean {
  return left.unitId === right.unitId && left.blockId === right.blockId;
}

function withActiveHead(job: GenerationJob, index: number): GenerationJob {
  return { ...job, active: index === 0 };
}

function envOf(ctx: AudiobookContext): AudioEnv {
  return { book: ctx.book, cast: ctx.cast, voices: ctx.voices };
}

function unitsIn(ctx: AudiobookContext, unitIds: string[]): ScriptUnit[] {
  return ctx.script.units.filter((unit) => unit.blocks !== null && unitIds.includes(unit.id));
}

@Injectable({ providedIn: 'root' })
export class AudiobookService {
  private readonly context = inject(AudiobookContextService);
  private readonly store = inject(AudiobookStoreService);
  private readonly pipelineStore = inject(PipelineStoreService);
  private readonly projects = inject(ProjectContextService);
  private readonly scripting = inject(ScriptingContextService);
  private readonly voices = inject(LibraryVoiceService);
  private readonly library = inject(LibraryContextService);
  private readonly integration = inject(IntegrationContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly singles = signal<Record<number, GenerationJob[]>>({});
  private readonly pipelines = signal<PipelineSnapshot[]>([]);
  private readonly finishedIds = new Set<number>();
  private readonly generations = new Map<number, Promise<void>>();

  readonly loading = this.context.loading;
  readonly error = this.context.error;
  readonly availability = computed(this.buildAvailability.bind(this));
  readonly running = this.pipelines.asReadonly();

  constructor() {
    watchWorkspacePath(this.workspace.current, this.clearGenerations.bind(this));
    inject(PipelineContextService).register(this.running);
  }

  isLoaded(projectId: number): boolean {
    return this.context.isLoaded(projectId);
  }

  bookOf(projectId: number): Audiobook | null {
    return this.context.bookOf(projectId);
  }

  viewOf(projectId: number): AudiobookView {
    return this.context.viewOf(projectId);
  }

  isGenerating(projectId: number, unitId?: string): boolean {
    const running = this.jobsOf(projectId);
    return unitId === undefined ? running.length > 0 : running.some((job) => job.unitId === unitId);
  }

  contextOf(projectId: number): AudiobookContext | null {
    const project = this.projects.projectById(projectId);
    const script = this.scripting.scriptOf(projectId);
    const book = this.bookOf(projectId);
    if (!project || !script || !book) {
      return null;
    }
    return buildContext({
      projectId,
      script,
      cast: this.scripting.castOf(projectId),
      book,
      view: this.viewOf(projectId),
      voices: this.library.voices.items(),
      availability: this.availability(),
      jobs: this.jobsOf(projectId),
    });
  }

  generateChaptersOf(projectId: number): GenerateChapter[] {
    const ctx = this.contextOf(projectId);
    return ctx ? generateChaptersOf(envOf(ctx), ctx.availability, ctx.script.units) : [];
  }

  generatePlanOf(projectId: number, unitIds: string[], overwrite = false): GeneratePlan | null {
    const ctx = this.contextOf(projectId);
    if (!ctx) {
      return null;
    }
    const units = unitsIn(ctx, unitIds);
    return generatePlanOf(
      envOf(ctx),
      ctx.availability,
      this.integration.cloudAccounts(),
      units,
      overwrite,
    );
  }

  messageText(message: AudiobookMessage): string {
    return this.languageService.translate(message.key, message.params);
  }

  reasonText(reason: StaleReason): string {
    return this.languageService.translate(REASON_KEYS[reason]);
  }

  issueText(issue: VoiceIssue): string {
    return this.languageService.translate(`audiobook.voice.issue.${issue.kind}`, {
      engine: issue.engine,
    });
  }

  async load(projectId: number): Promise<void> {
    await this.scripting.ensureLoaded(projectId);
    await this.library.voices.ensureLoaded();
    await this.context.load(projectId);
    this.pinUnit(projectId);
  }

  open(projectId: number): void {
    void this.projects.ensureLoaded();
    void this.ensureLoaded(projectId);
  }

  async ensureLoaded(projectId: number): Promise<void> {
    if (!this.isLoaded(projectId)) {
      await this.load(projectId);
    }
  }

  async reload(projectId: number): Promise<void> {
    await this.context.reload(projectId);
    this.pinUnit(projectId);
  }

  flush(projectId: number): Promise<void> {
    return this.context.flush(projectId);
  }

  async settled(projectId: number): Promise<void> {
    await this.generations.get(projectId);
    await this.flush(projectId);
  }

  selectUnit(projectId: number, unitId: string): void {
    const script = this.scripting.scriptOf(projectId);
    if (script && findUnit(script, unitId)) {
      this.context.patchView(projectId, { unit: unitId });
    }
  }

  setMode(projectId: number, mode: AudiobookMode): void {
    this.context.patchView(projectId, { mode });
  }

  gotoSegment(projectId: number, blockId: string): void {
    this.context.patchView(projectId, { mode: 'prod', goto: blockId });
  }

  consumeGoto(projectId: number): string | null {
    const pending = this.viewOf(projectId).goto;
    this.context.patchView(projectId, { goto: null });
    return pending;
  }

  setSpeakerVoice(projectId: number, speakerId: string, voiceId: number | null): void {
    this.mutate(projectId, (book) => edit.setSpeakerVoice(book, speakerId, voiceId), {
      persist: 'config',
      progress: true,
    });
  }

  setSpeakerSpeed(projectId: number, speakerId: string, speed: number): void {
    this.mutate(projectId, (book) => edit.setSpeakerSpeed(book, speakerId, speed), {
      persist: 'config',
      progress: true,
    });
  }

  addSpeaker(projectId: number, name: string): CastAddResult {
    return this.scripting.addCastMember(projectId, name);
  }

  renameSpeaker(projectId: number, speakerId: string, name: string): void {
    this.scripting.renameCastMember(projectId, speakerId, name);
  }

  removeSpeaker(projectId: number, speakerId: string): boolean {
    const row = this.contextOf(projectId)?.speakers.find((item) => item.member.id === speakerId);
    if (
      !row ||
      row.deleteBlock !== null ||
      !this.scripting.removeCastMember(projectId, speakerId)
    ) {
      return false;
    }
    this.mutate(projectId, (book) => edit.removeSpeakerVoice(book, speakerId), {
      persist: 'config',
      progress: false,
    });
    return true;
  }

  setMix(projectId: number, field: MixField, value: number): void {
    this.mutate(projectId, (book) => edit.setMix(book, field, value), {
      persist: 'mix',
      progress: false,
    });
  }

  async generate(projectId: number, unitIds: string[], overwrite = false): Promise<number> {
    const ctx = this.contextOf(projectId);
    if (!ctx) {
      return 0;
    }
    const start = audioStartOf(envOf(ctx), this.startableUnits(ctx, unitIds), overwrite);
    if (start.tasks.length === 0) {
      return 0;
    }
    await this.flush(projectId);
    try {
      await this.launch(projectId, start);
      return start.tasks.length;
    } catch (cause) {
      this.showFailure(cause);
      return 0;
    }
  }

  regenerate(projectId: number, blockId: string): RegenerateResult {
    const ctx = this.contextOf(projectId);
    const row = ctx?.segments.find((item) => item.block.id === blockId);
    if (!ctx || !ctx.unit || !row) {
      return 'noop';
    }
    if (ctx.blockers.length > 0) {
      return 'blocked';
    }
    if (isInProgress(row.state)) {
      return 'running';
    }
    this.startSingle(projectId, { unitId: ctx.unit.id, blockId, active: false });
    return 'started';
  }

  reset(): void {
    this.clearGenerations();
    this.context.reset();
  }

  private mutate(
    projectId: number,
    change: (book: Audiobook) => Audiobook,
    options: AudiobookCommit,
  ): void {
    const before = this.bookOf(projectId);
    if (!before) {
      return;
    }
    const next = change(before);
    if (next === before) {
      return;
    }
    this.pinUnit(projectId);
    this.context.commit(projectId, next, options);
  }

  private startSingle(projectId: number, job: GenerationJob): void {
    this.setSingles(projectId, [...(this.singles()[projectId] ?? []), job]);
    const previous = this.generations.get(projectId) ?? Promise.resolve();
    this.generations.set(projectId, previous.then(this.runSingle.bind(this, projectId, job)));
  }

  private async runSingle(projectId: number, job: GenerationJob): Promise<void> {
    await this.flush(projectId);
    const generated = await this.generateOne(projectId, job);
    this.setSingles(
      projectId,
      (this.singles()[projectId] ?? []).filter((item) => !sameJob(item, job)),
    );
    if (generated) {
      await this.projects.refreshModules(projectId);
    }
  }

  private async generateOne(projectId: number, job: GenerationJob): Promise<boolean> {
    const ctx = this.contextOf(projectId);
    const unit = ctx ? findUnit(ctx.script, job.unitId) : undefined;
    const block = findBlock(unit, job.blockId);
    const request = ctx && block ? segmentRequestOf(envOf(ctx), block) : null;
    if (!request) {
      return false;
    }
    try {
      const record = await this.store.audiobookSegmentGenerate(
        projectId,
        job.unitId,
        job.blockId,
        request,
      );
      this.applyRecord(projectId, job, record);
      return true;
    } catch (cause) {
      this.showFailure(cause);
      return false;
    }
  }

  private applyRecord(projectId: number, job: GenerationJob, record: AudioRecord): void {
    const book = this.bookOf(projectId);
    if (book) {
      this.context.storeBook(projectId, edit.putRecord(book, job.unitId, job.blockId, record));
    }
  }

  private async launch(projectId: number, start: AudioStart): Promise<PipelineSnapshot> {
    const snapshot = await this.pipelineStore.start(
      { kind: AUDIO_KIND, projectId, tasks: start.tasks, params: { requests: start.requests } },
      this.handleAudioEvent.bind(this, projectId),
    );
    this.trackStarted(snapshot);
    return snapshot;
  }

  private startableUnits(ctx: AudiobookContext, unitIds: string[]): ScriptUnit[] {
    return unitsIn(ctx, unitIds).filter(this.isStartable.bind(this, ctx));
  }

  private isStartable(ctx: AudiobookContext, unit: ScriptUnit): boolean {
    return (
      !this.isGenerating(ctx.projectId, unit.id) &&
      blockersOf(envOf(ctx), ctx.availability, unit).length === 0
    );
  }

  private setSingles(projectId: number, list: GenerationJob[]): void {
    this.singles.set({ ...this.singles(), [projectId]: list });
  }

  private jobsOf(projectId: number): GenerationJob[] {
    const singles = (this.singles()[projectId] ?? []).map(withActiveHead);
    return [...singles, ...audioJobsOf(this.pipelines(), projectId)];
  }

  private trackStarted(snapshot: PipelineSnapshot): void {
    const known = this.pipelines().some((pipeline) => pipeline.id === snapshot.id);
    if (!known && !this.finishedIds.has(snapshot.id)) {
      this.pipelines.set(withStarted(this.pipelines(), snapshot));
    }
  }

  private handleAudioEvent(projectId: number, event: PipelineEvent): void {
    if (event.type === 'finished') {
      void this.finishAudio(projectId, event.pipeline);
      return;
    }
    if (event.type === 'started' && this.finishedIds.has(event.pipeline.id)) {
      return;
    }
    this.pipelines.set(trackPipeline(this.pipelines(), event));
    if (event.type === 'task') {
      this.applyAudioTask(projectId, event.task);
    }
  }

  private applyAudioTask(projectId: number, task: PipelineTask): void {
    if (task.status === 'completed') {
      void this.context.refreshUnit(projectId, task.chapterId);
    } else if (task.status === 'failed') {
      this.toast('audiobook.toast.segmentFailed', { reason: task.error }, 'danger');
    }
  }

  private async finishAudio(projectId: number, pipeline: PipelineSnapshot): Promise<void> {
    this.finishedIds.add(pipeline.id);
    this.pipelines.set(withoutPipeline(this.pipelines(), pipeline.id));
    await Promise.all(
      pipelineUnits(pipeline).map(this.context.refreshUnit.bind(this.context, projectId)),
    );
    await this.projects.refreshModules(projectId);
    this.announceFinished(projectId, pipeline);
  }

  private announceFinished(projectId: number, pipeline: PipelineSnapshot): void {
    const name = this.projects.projectById(projectId)?.name ?? '';
    if (pipeline.failed > 0) {
      const params = { name, count: pipeline.failed };
      this.toast('audiobook.dialog.generate.failed', params, 'warning');
    } else if (pipeline.status === 'cancelled') {
      this.toast('audiobook.dialog.generate.cancelled', { name }, 'info');
    } else {
      this.toast('audiobook.dialog.generate.done', { name }, 'success');
    }
  }

  private showFailure(cause: unknown): void {
    this.toast('audiobook.toast.segmentFailed', { reason: toProjectError(cause).detail }, 'danger');
  }

  private toast(key: LanguageKey, params: Record<string, string | number>, tone: ToastTone): void {
    this.toasts.show(this.languageService.translate(key, params), tone);
  }

  private pinUnit(projectId: number): void {
    const view = this.viewOf(projectId);
    const ctx = view.unit === null ? this.contextOf(projectId) : null;
    if (ctx && ctx.unit) {
      this.context.patchView(projectId, { unit: ctx.unit.id });
    }
  }

  private buildAvailability(): VoiceAvailability {
    return { engines: this.voices.engines() };
  }

  private clearGenerations(): void {
    this.singles.set({});
    this.pipelines.set([]);
    this.finishedIds.clear();
    this.generations.clear();
  }
}
