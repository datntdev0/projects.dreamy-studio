import { inject, Injectable, signal } from '@angular/core';
import { NovelKnowledge } from '@services/models/novel.models';
import { toProjectError } from '@services/models/project.models';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { PromptContextService } from '@services/prompt-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { Translatable } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { HifiActivity, HifiCastMember, HifiContext } from './storyboard.hifi.models';
import { HifiContinuity } from './storyboard.hifi.models';
import { HifiFrameState, HifiGenerateRequest, HifiGenerateResult } from './storyboard.hifi.models';
import { HifiLocationRow, HifiLookbookWire, HifiLookRow, HifiRow } from './storyboard.hifi.models';
import { HifiLookEntryWire, SketchAssets } from './storyboard.hifi.models';
import { SketchCastRow } from './storyboard.hifi.models';
import { HifiRefSlot, HifiRunTarget, HifiSceneState } from './storyboard.hifi.models';
import { HifiSceneView } from './storyboard.hifi.models';
import { HifiSelection } from './storyboard.hifi.models';
import { HifiSettings, HifiSubject, StoryboardHifi } from './storyboard.hifi.models';
import { costumes, detectCast, emptyFrameState, emptyHifi } from './storyboard.hifi.rules';
import { detectProps, entryById, sceneStateOf } from './storyboard.hifi.rules';
import { characterOptions, outfitOptions, settingOptions } from './storyboard.hifi.rules';
import { sketchCast } from './storyboard.hifi.rules';
import { entryOfKb, frameCast, HIFI_ACTIVITY_LIMIT, HIFI_MAX_REFS } from './storyboard.hifi.rules';
import { hasLookImage, HIFI_LOOKBOOK_SCHEME, isLookbookRole } from './storyboard.hifi.rules';
import { isStaticPath } from './storyboard.hifi.rules';
import { withLook } from './storyboard.hifi.rules';
import { hifiCast, hifiDisplayStatus, hifiFrameKey, hifiFrameLabel } from './storyboard.hifi.rules';
import { hifiProgress, hifiPromptValues, hifiSubjects } from './storyboard.hifi.rules';
import { isHifiActive } from './storyboard.hifi.rules';
import { isHifiRunnable, lookEntries, pickLocation, renderRefs } from './storyboard.hifi.rules';
import { resolveHifiRefs } from './storyboard.hifi.rules';
import { Storyboard, StoryboardChapter, StoryboardFrame } from './storyboard.models';
import { StoryboardScene } from './storyboard.models';
import { StoryboardService } from './storyboard.service';

const PAUSE_POLL_MS = 250;
const RETRY_LIMIT = 1;
const EMPTY_BOOK: HifiLookbookWire = { entries: [] };

interface ChapterInputs {
  projectId: number;
  board: Storyboard;
  doc: StoryboardHifi;
  book: HifiLookbookWire;
  cast: HifiCastMember[];
  locations: HifiSubject[];
  subjects: HifiSubject[];
}

interface SceneCast {
  detected: HifiCastMember[];
  members: HifiCastMember[];
}

function toggled(items: string[], id: string): string[] {
  return items.includes(id) ? items.filter((item) => item !== id) : [...items, id];
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clockNow(): string {
  return new Date().toTimeString().slice(0, 8);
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
  private readonly books = signal<Record<number, HifiLookbookWire>>({});
  private readonly selections = signal<Record<number, string | null>>({});
  private readonly running = signal<Record<number, boolean>>({});
  private readonly paused = signal<Record<number, boolean>>({});
  private readonly currents = signal<Record<number, string | null>>({});
  private readonly activities = signal<Record<number, HifiActivity[]>>({});
  private readonly subjectCache = new WeakMap<NovelKnowledge, HifiSubject[]>();
  private readonly tokens = new Map<number, number>();
  private activitySeq = 0;

  readonly offline = signal<Record<number, boolean>>({});

  async ensureLoaded(projectId: number): Promise<void> {
    await this.storyboards.ensureLoaded(projectId);
    if (this.docs()[projectId]) {
      return;
    }
    const [doc, book] = await Promise.all([this.fetchDoc(projectId), this.fetchBook(projectId)]);
    this.books.update((books) => ({ ...books, [projectId]: book }));
    this.docs.update((docs) => ({ ...docs, [projectId]: doc }));
  }

  async reloadLookbook(projectId: number): Promise<void> {
    const book = await this.fetchBook(projectId);
    this.books.update((books) => ({ ...books, [projectId]: book }));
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
      review: rows.filter((row) => row.status === 'review').map((row) => row.key),
      selection: this.selectionOf(projectId, scenes),
      settings: inputs.doc.settings,
      running: this.running()[projectId] === true,
      paused: this.paused()[projectId] === true,
      activity: this.activities()[projectId] ?? [],
      maxRefs: HIFI_MAX_REFS[inputs.board.engine],
    };
  }

  sketchAssets(
    projectId: number,
    scene: StoryboardScene,
    none: string,
  ): SketchAssets | null {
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

  assignLook(projectId: number, sceneId: string, kbId: string, variantId: string | null): void {
    this.patchScene(projectId, sceneId, (scene) => withLook(scene, kbId, variantId));
    this.unblockScene(projectId, sceneId);
  }

  assignLocation(projectId: number, sceneId: string, entryId: string | null): void {
    this.patchScene(projectId, sceneId, (scene) => ({
      ...scene,
      location: entryId,
      locationVariant: null,
    }));
    this.unblockScene(projectId, sceneId);
  }

  assignLocationVariant(projectId: number, sceneId: string, variantId: string | null): void {
    this.patchScene(projectId, sceneId, (scene) => ({ ...scene, locationVariant: variantId }));
  }

  toggleSceneCast(projectId: number, sceneId: string, kbId: string, current: string[]): void {
    this.patchScene(projectId, sceneId, (scene) => ({ ...scene, cast: toggled(current, kbId) }));
    this.unblockScene(projectId, sceneId);
  }

  resetSceneCast(projectId: number, sceneId: string): void {
    this.patchScene(projectId, sceneId, (scene) => ({ ...scene, cast: null }));
  }

  toggleProp(projectId: number, sceneId: string, entryId: string): void {
    this.patchScene(projectId, sceneId, (scene) => ({
      ...scene,
      props: toggled(scene.props, entryId),
    }));
  }

  toggleCast(projectId: number, key: string, kbId: string, current: string[]): void {
    const cast = current.includes(kbId) ? current.filter((id) => id !== kbId) : [...current, kbId];
    this.patchFrame(projectId, key, { cast });
    this.unblock(projectId, key);
  }

  resetCast(projectId: number, key: string): void {
    this.patchFrame(projectId, key, { cast: null });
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

  approve(projectId: number, key: string): void {
    this.patchFrame(projectId, key, { status: 'approved', note: '' });
  }

  approveAll(projectId: number): void {
    const keys = this.contextOf(projectId)?.review ?? [];
    keys.forEach((key) => this.approve(projectId, key));
    this.log(
      projectId,
      '—',
      { key: 'storyboard.hifi.log.approved', params: { n: keys.length } },
      'success',
    );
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
    const key = paused ? 'storyboard.hifi.log.paused' : 'storyboard.hifi.log.resumed';
    this.log(projectId, '—', { key }, 'muted');
  }

  stop(projectId: number): void {
    this.tokens.set(projectId, (this.tokens.get(projectId) ?? 0) + 1);
    this.setRunning(projectId, false);
    const doc = this.docs()[projectId];
    const queued = Object.entries(doc?.frames ?? {}).filter(([, state]) =>
      isHifiActive(state.status),
    );
    queued.forEach(([key]) => this.patchFrame(projectId, key, { status: 'pending' }));
    this.log(projectId, '—', { key: 'storyboard.hifi.log.stopped' }, 'warning');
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
    const engine = this.storyboards.boardOf(projectId)?.engine ?? 'flow';
    this.log(
      projectId,
      '—',
      { key: 'storyboard.hifi.log.start', params: { n: targets.length, engine } },
      'info',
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
    const progress = this.contextOf(projectId)?.progress;
    this.log(
      projectId,
      '—',
      {
        key: 'storyboard.hifi.log.done',
        params: {
          approved: progress?.approved ?? 0,
          review: progress?.review ?? 0,
          blocked: progress?.blocked ?? 0,
        },
      },
      'success',
    );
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
    const label = hifiFrameLabel(view.no, row.frame.index);
    const names = row.resolution.slots.map((slot) => slot.label).join(', ');
    this.log(
      projectId,
      label,
      { key: 'storyboard.hifi.log.refs', params: { n: row.resolution.slots.length, names } },
      'muted',
    );
    const blocking = row.resolution.issues.find((issue) => issue.blocking);
    if (blocking) {
      const note = this.language.translate(blocking.text.key, blocking.text.params);
      this.patchFrame(projectId, key, { status: 'blocked', note });
      this.log(
        projectId,
        label,
        { key: 'storyboard.hifi.log.blocked', params: { note } },
        'warning',
      );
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
    const label = hifiFrameLabel(view.no, row.frame.index);
    this.patchFrame(projectId, row.key, { status: 'generating' });
    const request: HifiGenerateRequest = {
      projectId,
      sceneId: view.scene.id,
      index: row.frame.index,
      engine: this.storyboards.boardOf(projectId)?.engine ?? 'flow',
      prompt: this.promptOf(view.scene, row),
      references: row.resolution.slots.map((slot) => slot.path),
    };
    for (let attempt = 0; attempt <= RETRY_LIMIT && this.isLive(projectId, token); attempt += 1) {
      try {
        const result = await this.ipc.invoke<HifiGenerateResult>('storyboard_hifi_generate', {
          request,
        });
        if (this.isLive(projectId, token)) {
          this.complete(projectId, row, result.path, label);
        }
        return;
      } catch (cause) {
        const detail = toProjectError(cause).detail;
        const retry = attempt < RETRY_LIMIT;
        const logKey = retry ? 'storyboard.hifi.log.retry' : 'storyboard.hifi.log.failed';
        this.log(projectId, label, { key: logKey, params: { detail } }, 'danger');
        if (!retry && this.isLive(projectId, token)) {
          this.patchFrame(projectId, row.key, { status: 'failed', note: detail });
        }
      }
    }
  }

  private complete(projectId: number, row: HifiRow, path: string, label: string): void {
    const state = this.frameState(projectId, row.key);
    const no = (state.renders.at(-1)?.no ?? 0) + 1;
    const render = {
      no,
      path,
      at: new Date().toISOString(),
      refs: renderRefs(row.resolution.slots),
    };
    const auto = this.docs()[projectId]?.settings.approvePolicy === 'auto';
    this.patchFrame(projectId, row.key, {
      status: auto ? 'approved' : 'review',
      renders: [...state.renders, render],
      active: no,
      note: '',
    });
    this.log(
      projectId,
      label,
      { key: 'storyboard.hifi.log.generated', params: { no, n: row.resolution.slots.length } },
      'success',
    );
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
      book: this.books()[projectId] ?? EMPTY_BOOK,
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
      const sceneState = sceneStateOf(inputs.doc.scenes[scene.id]);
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
    const rows: HifiRow[] = [];
    let continuity: HifiContinuity | null = null;
    for (const frame of scene.frames) {
      const row = this.rowOf(inputs, {
        scene,
        no,
        sceneState,
        inherited,
        detected: sceneCast,
        frame,
        continuity,
      });
      rows.push(row);
      if (row.status === 'approved' && row.render) {
        continuity = { index: frame.index, path: row.render.path };
      }
    }
    const members = this.sceneMembers(rows, sceneCast, inputs.cast);
    const cast: SceneCast = { detected, members };
    return {
      scene,
      no,
      rows,
      looks: members.map((member) => this.lookRow(inputs, member, sceneState, inherited, cast)),
      location: this.locationRow(inputs, scene, no, sceneState),
      progress: hifiProgress(rows.map((row) => row.status)),
      castCustom: sceneState.cast !== null,
      castIds: sceneCast.map((member) => member.kbId),
      ...this.propParts(inputs, scene, sceneState, members),
    };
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

  private propParts(
    inputs: ChapterInputs,
    scene: StoryboardScene,
    sceneState: HifiSceneState,
    members: HifiCastMember[],
  ): Pick<HifiSceneView, 'props' | 'suggestions' | 'addableCast' | 'addableProps'> {
    const props = sceneState.props
      .map((id) => entryById(inputs.book, id))
      .filter((entry): entry is HifiLookEntryWire => entry !== null);
    const used = new Set(sceneState.props);
    const present = new Set(members.map((member) => member.kbId));
    return {
      props,
      suggestions: detectProps(scene, inputs.book, inputs.subjects).filter(
        (entry) => !used.has(entry.id),
      ),
      addableCast: inputs.cast.filter((member) => !present.has(member.kbId)),
      addableProps: lookEntries(inputs.book, 'artifact').filter(
        (entry) => !used.has(entry.id) && hasLookImage(entry),
      ),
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
      continuity: HifiContinuity | null;
    },
  ): HifiRow {
    const key = hifiFrameKey(part.scene.id, part.frame.index);
    const state = inputs.doc.frames[key] ?? emptyFrameState();
    const members = frameCast(state, part.detected, inputs.cast);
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
        continuity: part.continuity,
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

  private sceneMembers(
    rows: HifiRow[],
    detected: HifiCastMember[],
    cast: HifiCastMember[],
  ): HifiCastMember[] {
    const ids = new Set([
      ...detected.map((member) => member.kbId),
      ...rows.flatMap((row) => row.state.cast ?? []),
    ]);
    return cast.filter((member) => ids.has(member.kbId));
  }

  private lookRow(
    inputs: ChapterInputs,
    member: HifiCastMember,
    sceneState: HifiSceneState,
    inherited: Record<string, string>,
    cast: SceneCast,
  ): HifiLookRow {
    const entry = entryOfKb(inputs.book, member.kbId);
    return {
      member,
      entry,
      costumes: entry ? costumes(entry) : [],
      assigned: sceneState.looks[member.kbId] ?? null,
      inherited: inherited[member.kbId] ?? null,
      detected: cast.detected.includes(member),
    };
  }

  private locationRow(
    inputs: ChapterInputs,
    scene: StoryboardScene,
    no: string,
    sceneState: HifiSceneState,
  ): HifiLocationRow {
    const pick = pickLocation({
      book: inputs.book,
      engine: inputs.board.engine,
      settings: inputs.doc.settings,
      scene,
      sceneNo: no,
      sceneState,
      inherited: {},
      frame: { index: 0, row: 0, col: 0, path: '' },
      frameState: emptyFrameState(),
      cast: [],
      locations: inputs.locations,
      continuity: null,
    });
    return {
      entries: lookEntries(inputs.book, 'location'),
      entry: pick?.entry ?? null,
      variantId: pick?.variant.id ?? null,
      detected: sceneState.location === null && pick !== null,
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
      prompt: this.promptOf(view.scene, row),
      removed,
      addable: (inputs?.book.entries ?? []).filter(
        (entry) => !used.has(entry.id) && hasLookImage(entry),
      ),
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
    return this.docs()[projectId]?.frames[key] ?? emptyFrameState();
  }

  private unblock(projectId: number, key: string): void {
    if (this.frameState(projectId, key).status === 'blocked') {
      this.patchFrame(projectId, key, { status: 'pending', note: '' });
    }
  }

  private unblockScene(projectId: number, sceneId: string): void {
    const frames = this.docs()[projectId]?.frames ?? {};
    Object.keys(frames)
      .filter((key) => key.startsWith(`${sceneId}#`))
      .forEach((key) => this.unblock(projectId, key));
  }

  private patchFrame(projectId: number, key: string, patch: Partial<HifiFrameState>): void {
    this.mutate(projectId, (doc) => ({
      ...doc,
      frames: { ...doc.frames, [key]: { ...(doc.frames[key] ?? emptyFrameState()), ...patch } },
    }));
  }

  private patchScene(
    projectId: number,
    sceneId: string,
    change: (scene: HifiSceneState) => HifiSceneState,
  ): void {
    this.mutate(projectId, (doc) => ({
      ...doc,
      scenes: { ...doc.scenes, [sceneId]: change(sceneStateOf(doc.scenes[sceneId])) },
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

  private log(
    projectId: number,
    frame: string,
    text: Translatable,
    tone: HifiActivity['tone'],
  ): void {
    this.activitySeq += 1;
    const line: HifiActivity = { id: this.activitySeq, at: clockNow(), frame, text, tone };
    this.activities.update((items) => ({
      ...items,
      [projectId]: [line, ...(items[projectId] ?? [])].slice(0, HIFI_ACTIVITY_LIMIT),
    }));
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

  private async fetchBook(projectId: number): Promise<HifiLookbookWire> {
    try {
      return (
        (await this.ipc.invoke<HifiLookbookWire | null>('lookbook_get', { projectId })) ??
        EMPTY_BOOK
      );
    } catch {
      return EMPTY_BOOK;
    }
  }
}
