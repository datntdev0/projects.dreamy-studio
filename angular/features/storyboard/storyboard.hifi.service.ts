import { inject, Injectable, signal } from '@angular/core';
import { NovelKnowledge } from '@services/models/novel.models';
import { toProjectError } from '@services/models/project.models';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { PromptContextService } from '@services/prompt-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { HifiCastMember, HifiContext } from './storyboard.hifi.models';
import { HifiFrameState, HifiGenerateRequest, HifiGenerateResult } from './storyboard.hifi.models';
import { HifiLookbookWire, HifiRow } from './storyboard.hifi.models';
import { SketchAssets } from './storyboard.hifi.models';
import { SketchCastRow } from './storyboard.hifi.models';
import { HifiRefSlot, HifiRunTarget, HifiSceneState } from './storyboard.hifi.models';
import { HifiSceneView } from './storyboard.hifi.models';
import { HifiSelection } from './storyboard.hifi.models';
import { HifiSettings, HifiSubject, StoryboardHifi } from './storyboard.hifi.models';
import { beatCast, detectCast, emptyHifi } from './storyboard.hifi.rules';
import { sceneStateOf } from './storyboard.hifi.rules';
import { characterOptions, outfitOptions, settingOptions } from './storyboard.hifi.rules';
import { sketchCast } from './storyboard.hifi.rules';
import { frameCast, HIFI_MAX_REFS } from './storyboard.hifi.rules';
import { hasLookImage, HIFI_LOOKBOOK_SCHEME, isLookbookRole } from './storyboard.hifi.rules';
import { frameStateOf, hasCustomRefs, isStaticPath } from './storyboard.hifi.rules';
import { hifiCast, hifiDisplayStatus, hifiFrameKey } from './storyboard.hifi.rules';
import { hifiProgress, hifiPromptValues, hifiSubjects } from './storyboard.hifi.rules';
import { isHifiActive } from './storyboard.hifi.rules';
import { isHifiRunnable, renderRefs } from './storyboard.hifi.rules';
import { sketchSceneState } from './storyboard.hifi.rules';
import { resolveHifiRefs } from './storyboard.hifi.rules';
import { Storyboard, StoryboardChapter, StoryboardFrame } from './storyboard.models';
import { StoryboardScene } from './storyboard.models';
import { StoryboardService } from './storyboard.service';

const PAUSE_POLL_MS = 250;
const RETRY_LIMIT = 1;

interface ChapterInputs {
  projectId: number;
  board: Storyboard;
  doc: StoryboardHifi;
  book: HifiLookbookWire;
  cast: HifiCastMember[];
  locations: HifiSubject[];
  subjects: HifiSubject[];
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sceneNoOf(chapter: StoryboardChapter, index: number): string {
  return `${chapter.no}.${index + 1}`;
}

@Injectable({ providedIn: 'root' })
export class StoryboardHifiService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly storyboards = inject(StoryboardService);
  private readonly scripting = inject(ScriptingContextService);
  private readonly prompts = inject(PromptContextService);
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly docs = signal<Record<number, StoryboardHifi>>({});
  private readonly selections = signal<Record<number, string | null>>({});
  private readonly running = signal<Record<number, boolean>>({});
  private readonly paused = signal<Record<number, boolean>>({});
  private readonly currents = signal<Record<number, string | null>>({});
  private readonly subjectCache = new WeakMap<NovelKnowledge, HifiSubject[]>();
  private readonly tokens = new Map<number, number>();

  readonly offline = signal<Record<number, boolean>>({});

  async ensureLoaded(projectId: number): Promise<void> {
    await this.storyboards.ensureLoaded(projectId);
    if (this.docs()[projectId]) {
      return;
    }
    const doc = await this.fetchDoc(projectId);
    this.docs.update((docs) => ({ ...docs, [projectId]: doc }));
  }

  contextOf(projectId: number): HifiContext | null {
    const ctx = this.storyboards.contextOf(projectId);
    const inputs = this.inputsOf(projectId);
    if (!ctx || !inputs) {
      return null;
    }
    const scenes = ctx.chapter ? this.chapterViews(inputs, ctx.chapter) : [];
    const rows = scenes.flatMap((view) => view.rows);
    return {
      projectId,
      loaded: true,
      cast: inputs.cast,
      scenes,
      progress: hifiProgress(rows.map((row) => row.status)),
      runnable: rows.filter((row) => isHifiRunnable(row.status)).map((row) => row.key),
      selection: this.selectionOf(projectId, scenes),
      settings: inputs.doc.settings,
      running: this.running()[projectId] === true,
      paused: this.paused()[projectId] === true,
      maxRefs: HIFI_MAX_REFS[inputs.board.engine],
    };
  }

  sketchAssets(projectId: number, scene: StoryboardScene, none: string): SketchAssets | null {
    const inputs = this.inputsOf(projectId);
    if (!inputs) {
      return null;
    }
    const members = sketchCast(scene, inputs.cast);
    const taken = new Set(members.map((member) => member.kbId));
    return {
      settingOptions: settingOptions(inputs.book, none),
      castIds: [...taken],
      cast: members.map((member) => this.sketchCastRow(inputs, scene, member, taken, none)),
      addable: characterOptions(inputs.cast, taken),
    };
  }

  chapterProgress(projectId: number, chapter: StoryboardChapter): HifiContext['progress'] | null {
    const inputs = this.inputsOf(projectId);
    if (!inputs) {
      return null;
    }
    const rows = this.chapterViews(inputs, chapter).flatMap((view) => view.rows);
    return hifiProgress(rows.map((row) => row.status));
  }

  imageUrl(path: string): string {
    return isStaticPath(path) ? path : this.storyboards.mediaUrl(path);
  }

  refUrl(slot: HifiRefSlot): string {
    if (isStaticPath(slot.path) || !isLookbookRole(slot.role)) {
      return this.imageUrl(slot.path);
    }
    return this.ipc.mediaUrl(HIFI_LOOKBOOK_SCHEME, slot.path);
  }

  selectFrame(projectId: number, key: string | null): void {
    this.selections.update((items) => ({ ...items, [projectId]: key }));
  }

  updateSettings(projectId: number, patch: Partial<HifiSettings>): void {
    this.mutate(projectId, (doc) => ({ ...doc, settings: { ...doc.settings, ...patch } }));
  }

  resetRefs(projectId: number, key: string): void {
    this.patchFrame(projectId, key, { cast: null, extra: [], removed: [] });
    this.unblock(projectId, key);
  }

  editPrompt(projectId: number, key: string, prompt: string): void {
    if (this.frameState(projectId, key).prompt !== prompt) {
      this.patchFrame(projectId, key, { prompt });
    }
  }

  async generatePrompt(projectId: number, selection: HifiSelection): Promise<void> {
    await this.prompts.ensureLoaded();
    const prompt = this.promptOf(selection.view.scene, selection.row);
    this.patchFrame(projectId, selection.row.key, { prompt });
  }

  addExtra(projectId: number, key: string, entryId: string): void {
    const state = this.frameState(projectId, key);
    if (!state.extra.includes(entryId)) {
      this.patchFrame(projectId, key, { extra: [...state.extra, entryId] });
    }
  }

  toggleRef(projectId: number, key: string, refKey: string): void {
    const state = this.frameState(projectId, key);
    const removed = state.removed.includes(refKey)
      ? state.removed.filter((item) => item !== refKey)
      : [...state.removed, refKey];
    const extra = refKey.startsWith('extra:')
      ? state.extra.filter((id) => `extra:${id}` !== refKey)
      : state.extra;
    this.patchFrame(projectId, key, refKey.startsWith('extra:') ? { extra } : { removed });
  }

  useRender(projectId: number, key: string, no: number): void {
    this.patchFrame(projectId, key, { active: no });
  }

  isRunning(projectId: number): boolean {
    return this.running()[projectId] === true;
  }

  currentOf(projectId: number): string | null {
    return this.currents()[projectId] ?? null;
  }

  async runChapter(projectId: number): Promise<void> {
    const ctx = this.contextOf(projectId);
    await this.run(projectId, ctx?.runnable.map(this.targetOf.bind(this)) ?? []);
  }

  async runScene(projectId: number, sceneId: string): Promise<void> {
    const keys = this.contextOf(projectId)?.runnable ?? [];
    await this.run(
      projectId,
      keys.filter((key) => key.startsWith(`${sceneId}#`)).map(this.targetOf.bind(this)),
    );
  }

  async regenerate(projectId: number, key: string): Promise<void> {
    await this.run(projectId, [this.targetOf(key)]);
  }

  togglePause(projectId: number): void {
    const paused = !this.paused()[projectId];
    this.paused.update((items) => ({ ...items, [projectId]: paused }));
  }

  stop(projectId: number): void {
    this.tokens.set(projectId, (this.tokens.get(projectId) ?? 0) + 1);
    this.setRunning(projectId, false);
    const doc = this.docs()[projectId];
    const queued = Object.entries(doc?.frames ?? {}).filter(([, state]) =>
      isHifiActive(state.status),
    );
    queued.forEach(([key]) => this.patchFrame(projectId, key, { status: 'pending' }));
  }

  private async run(projectId: number, targets: HifiRunTarget[]): Promise<void> {
    if (this.isRunning(projectId) || targets.length === 0) {
      return;
    }
    const token = (this.tokens.get(projectId) ?? 0) + 1;
    this.tokens.set(projectId, token);
    this.setRunning(projectId, true);
    targets.forEach((target) =>
      this.patchFrame(projectId, this.keyOf(target), { status: 'queued', note: '' }),
    );
    for (const target of targets) {
      await this.waitWhilePaused(projectId, token);
      if (!this.isLive(projectId, token)) {
        return;
      }
      await this.process(projectId, target, token);
    }
    this.finish(projectId, token);
  }

  private finish(projectId: number, token: number): void {
    if (!this.isLive(projectId, token)) {
      return;
    }
    this.setRunning(projectId, false);
  }

  private async process(projectId: number, target: HifiRunTarget, token: number): Promise<void> {
    const key = this.keyOf(target);
    this.currents.update((items) => ({ ...items, [projectId]: key }));
    this.selectFrame(projectId, key);
    this.patchFrame(projectId, key, { status: 'resolving' });
    const located = this.locate(projectId, target);
    if (!located) {
      this.patchFrame(projectId, key, { status: 'pending' });
      return;
    }
    const { view, row } = located;
    const blocking = row.resolution.issues.find((issue) => issue.blocking);
    if (blocking) {
      const note = this.language.translate(blocking.text.key, blocking.text.params);
      this.patchFrame(projectId, key, { status: 'blocked', note });
      return;
    }
    await this.generate(projectId, view, row, token);
  }

  private async generate(
    projectId: number,
    view: HifiSceneView,
    row: HifiRow,
    token: number,
  ): Promise<void> {
    this.patchFrame(projectId, row.key, { status: 'generating' });
    const request: HifiGenerateRequest = {
      projectId,
      sceneId: view.scene.id,
      index: row.frame.index,
      engine: this.storyboards.boardOf(projectId)?.engine ?? 'flow',
      prompt: row.state.prompt.trim() || this.promptOf(view.scene, row),
      references: row.resolution.slots.map((slot) => slot.path),
    };
    for (let attempt = 0; attempt <= RETRY_LIMIT && this.isLive(projectId, token); attempt += 1) {
      try {
        const result = await this.ipc.invoke<HifiGenerateResult>('storyboard_hifi_generate', {
          request,
        });
        if (this.isLive(projectId, token)) {
          this.complete(projectId, row, result.path);
        }
        return;
      } catch (cause) {
        const detail = toProjectError(cause).detail;
        const retry = attempt < RETRY_LIMIT;
        if (!retry && this.isLive(projectId, token)) {
          this.patchFrame(projectId, row.key, { status: 'failed', note: detail });
        }
      }
    }
  }

  private complete(projectId: number, row: HifiRow, path: string): void {
    const state = this.frameState(projectId, row.key);
    const no = (state.renders.at(-1)?.no ?? 0) + 1;
    const render = {
      no,
      path,
      at: new Date().toISOString(),
      refs: renderRefs(row.resolution.slots),
    };
    this.patchFrame(projectId, row.key, {
      status: 'done',
      renders: [...state.renders, render],
      active: no,
      note: '',
    });
  }

  private async waitWhilePaused(projectId: number, token: number): Promise<void> {
    while (this.paused()[projectId] && this.isLive(projectId, token)) {
      await wait(PAUSE_POLL_MS);
    }
  }

  private isLive(projectId: number, token: number): boolean {
    return this.tokens.get(projectId) === token && this.isRunning(projectId);
  }

  private setRunning(projectId: number, on: boolean): void {
    this.running.update((items) => ({ ...items, [projectId]: on }));
    this.paused.update((items) => ({ ...items, [projectId]: false }));
    if (!on) {
      this.currents.update((items) => ({ ...items, [projectId]: null }));
    }
  }

  private locate(
    projectId: number,
    target: HifiRunTarget,
  ): { view: HifiSceneView; row: HifiRow } | null {
    const inputs = this.inputsOf(projectId);
    const chapter = inputs?.board.chapters.find((item) =>
      item.scenes.some((scene) => scene.id === target.sceneId),
    );
    if (!inputs || !chapter) {
      return null;
    }
    const view = this.chapterViews(inputs, chapter).find(
      (item) => item.scene.id === target.sceneId,
    );
    const row = view?.rows.find((item) => item.frame.index === target.index);
    return view && row ? { view, row } : null;
  }

  private inputsOf(projectId: number): ChapterInputs | null {
    const board = this.storyboards.boardOf(projectId);
    const doc = this.docs()[projectId];
    if (!board || !doc) {
      return null;
    }
    const subjects = this.subjectsOf(projectId);
    return {
      projectId,
      board,
      doc,
      book: this.storyboards.bookOf(projectId),
      cast: hifiCast(this.storyboards.charactersOf(projectId), subjects),
      locations: subjects.filter((subject) => subject.kind === 'location'),
      subjects,
    };
  }

  private subjectsOf(projectId: number): HifiSubject[] {
    const knowledge = this.scripting.knowledgeOf(projectId);
    if (!knowledge) {
      return [];
    }
    const cached = this.subjectCache.get(knowledge);
    if (cached) {
      return cached;
    }
    const subjects = hifiSubjects(knowledge);
    this.subjectCache.set(knowledge, subjects);
    return subjects;
  }

  private chapterViews(inputs: ChapterInputs, chapter: StoryboardChapter): HifiSceneView[] {
    const inherited: Record<string, string> = {};
    const views: HifiSceneView[] = [];
    for (const [index, scene] of chapter.scenes.entries()) {
      const sceneState = sketchSceneState(sceneStateOf(inputs.doc.scenes[scene.id]), scene, inputs);
      const no = sceneNoOf(chapter, index);
      views.push(this.sceneView(inputs, scene, no, sceneState, { ...inherited }));
      Object.assign(inherited, sceneState.looks);
    }
    return views;
  }

  private sceneView(
    inputs: ChapterInputs,
    scene: StoryboardScene,
    no: string,
    sceneState: HifiSceneState,
    inherited: Record<string, string>,
  ): HifiSceneView {
    const detected = detectCast(scene, inputs.cast);
    const sceneCast = frameCast(sceneState, detected, inputs.cast);
    const rows = scene.frames.map((frame) =>
      this.rowOf(inputs, { scene, no, sceneState, inherited, detected: sceneCast, frame }),
    );
    return { scene, no, rows, progress: hifiProgress(rows.map((row) => row.status)) };
  }

  private sketchCastRow(
    inputs: ChapterInputs,
    scene: StoryboardScene,
    member: HifiCastMember,
    taken: Set<string>,
    none: string,
  ): SketchCastRow {
    const others = new Set([...taken].filter((id) => id !== member.kbId));
    return {
      member,
      pick: scene.outfits[member.kbId] ?? null,
      options: outfitOptions(inputs.book, member, none),
      characterOptions: characterOptions(inputs.cast, others),
    };
  }

  private rowOf(
    inputs: ChapterInputs,
    part: {
      scene: StoryboardScene;
      no: string;
      sceneState: HifiSceneState;
      inherited: Record<string, string>;
      detected: HifiCastMember[];
      frame: StoryboardFrame;
    },
  ): HifiRow {
    const key = hifiFrameKey(part.scene.id, part.frame.index);
    const state = frameStateOf(inputs.doc.frames[key]);
    const beat = beatCast(part.scene, part.frame.index, part.detected);
    const members = frameCast(state, beat, inputs.cast);
    const resolution = resolveHifiRefs(
      {
        book: inputs.book,
        engine: inputs.board.engine,
        settings: inputs.doc.settings,
        scene: part.scene,
        sceneNo: part.no,
        sceneState: part.sceneState,
        inherited: part.inherited,
        frame: part.frame,
        frameState: state,
        cast: members,
        locations: inputs.locations,
      },
      members,
    );
    const render = state.renders.find((item) => item.no === state.active) ?? null;
    return {
      key,
      frame: part.frame,
      cast: members.map((member) => member.kbId),
      state,
      status: hifiDisplayStatus(state, render, resolution),
      resolution,
      render,
      current: this.currents()[inputs.projectId] === key,
    };
  }

  private selectionOf(projectId: number, scenes: HifiSceneView[]): HifiSelection | null {
    const key = this.selections()[projectId] ?? null;
    const view = scenes.find((item) => item.rows.some((row) => row.key === key));
    const row = view?.rows.find((item) => item.key === key);
    if (!view || !row) {
      return null;
    }
    const inputs = this.inputsOf(projectId);
    const removed = inputs ? this.removedSlots(inputs, view, row) : [];
    const used = new Set(row.resolution.slots.map((slot) => slot.key.split(':')[1]));
    return {
      view,
      row,
      removed,
      addable: (inputs?.book.entries ?? [])
        .filter((entry) => !used.has(entry.id) && hasLookImage(entry))
        .map((entry) => ({ value: entry.id, label: entry.name })),
      customRefs: hasCustomRefs(row.state),
    };
  }

  private removedSlots(inputs: ChapterInputs, view: HifiSceneView, row: HifiRow): HifiRefSlot[] {
    if (row.state.removed.length === 0) {
      return [];
    }
    const clean = {
      ...inputs,
      doc: {
        ...inputs.doc,
        frames: { ...inputs.doc.frames, [row.key]: { ...row.state, removed: [] } },
      },
    };
    const chapter = clean.board.chapters.find((item) =>
      item.scenes.some((scene) => scene.id === view.scene.id),
    );
    const fresh = chapter
      ? this.chapterViews(clean, chapter).find((item) => item.scene.id === view.scene.id)
      : null;
    const full = fresh?.rows.find((item) => item.key === row.key)?.resolution;
    return [...(full?.slots ?? []), ...(full?.dropped ?? [])].filter((slot) =>
      row.state.removed.includes(slot.key),
    );
  }

  private promptOf(scene: StoryboardScene, row: HifiRow): string {
    return this.prompts.render(
      'storyboard.hifi',
      hifiPromptValues(scene, row.frame.index, row.resolution.slots),
    );
  }

  private targetOf(key: string): HifiRunTarget {
    const [sceneId, index] = key.split('#');
    return { sceneId, index: Number(index) };
  }

  private keyOf(target: HifiRunTarget): string {
    return hifiFrameKey(target.sceneId, target.index);
  }

  private frameState(projectId: number, key: string): HifiFrameState {
    return frameStateOf(this.docs()[projectId]?.frames[key]);
  }

  private unblock(projectId: number, key: string): void {
    if (this.frameState(projectId, key).status === 'blocked') {
      this.patchFrame(projectId, key, { status: 'pending', note: '' });
    }
  }

  private patchFrame(projectId: number, key: string, patch: Partial<HifiFrameState>): void {
    this.mutate(projectId, (doc) => ({
      ...doc,
      frames: { ...doc.frames, [key]: { ...frameStateOf(doc.frames[key]), ...patch } },
    }));
  }

  private mutate(projectId: number, change: (doc: StoryboardHifi) => StoryboardHifi): void {
    const doc = change(this.docs()[projectId] ?? emptyHifi(projectId));
    this.docs.update((docs) => ({ ...docs, [projectId]: doc }));
    if (!this.offline()[projectId]) {
      void this.ipc
        .invoke('storyboard_hifi_save', { projectId, hifi: doc })
        .catch(this.failSave.bind(this));
    }
  }

  private failSave(cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(
      `${this.language.translate('storyboard.hifi.toast.saveFailed')} ${detail}`.trim(),
      'danger',
    );
  }

  private async fetchDoc(projectId: number): Promise<StoryboardHifi> {
    try {
      const doc = await this.ipc.invoke<StoryboardHifi | null>('storyboard_hifi_get', {
        projectId,
      });
      return doc ?? emptyHifi(projectId);
    } catch {
      this.offline.update((items) => ({ ...items, [projectId]: true }));
      return emptyHifi(projectId);
    }
  }
}
