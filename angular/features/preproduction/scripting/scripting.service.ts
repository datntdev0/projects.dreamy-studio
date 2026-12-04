import { inject, Injectable } from '@angular/core';
import { ProjectSummary } from '@services/models/project.models';
import { BlockType, CastAddResult, CastMember, findBlock } from '@services/models/scripting.models';
import { Script, ScriptChange, ScriptPreset } from '@services/models/scripting.models';
import { ScriptUnit, ScriptView, ViewFocus } from '@services/models/scripting.models';
import { activeUnit, chaptersOf } from '@services/models/scripting.models';
import { targetOf, usesTranslation } from '@services/models/scripting.models';
import { NovelContextService } from '@services/novel-context.service';
import {
  ScriptingContextService,
  ScriptingPersist,
} from '@services/preproduction-scripting-context.service';
import { ProjectContextService } from '@services/project-context.service';

import { buildContext } from './scripting.context';
import * as edit from './scripting.edit';
import { BlockPatch, MoveDirection, ScriptContext } from './scripting.models';
import { ScriptSource, SourceParagraph } from './scripting.models';
import { nextChapterRange, nextUnitChapters } from './scripting.rules';
import { chapterParagraphs, unitSource } from './scripting.source';

interface Editable {
  project: ProjectSummary;
  script: Script;
  unit: ScriptUnit;
  cast: CastMember[];
}

function stampNow(): string {
  return new Date().toISOString();
}

@Injectable({ providedIn: 'root' })
export class ScriptingService {
  private readonly context = inject(ScriptingContextService);
  private readonly projects = inject(ProjectContextService);
  private readonly novels = inject(NovelContextService);
  private readonly translation = inject(NovelContextService).translation;

  readonly loading = this.context.loading;
  readonly error = this.context.error;

  isLoaded(projectId: number): boolean {
    return this.context.isLoaded(projectId);
  }

  scriptOf(projectId: number): Script | null {
    return this.context.scriptOf(projectId);
  }

  viewOf(projectId: number): ScriptView {
    return this.context.viewOf(projectId);
  }

  contextOf(projectId: number): ScriptContext | null {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    if (!project || !script) {
      return null;
    }
    return buildContext({
      projectId,
      script,
      view: this.viewOf(projectId),
      kb: this.context.kbOf(projectId),
      hasNovel: project.novelId !== null,
      chapters: this.chapterMap(project, script),
      novelChapters: this.novelChapters(project),
    });
  }

  load(projectId: number): Promise<void> {
    return this.context.load(projectId);
  }

  ensureLoaded(projectId: number): Promise<void> {
    return this.context.ensureLoaded(projectId);
  }

  ensureSources(projectId: number): Promise<void> {
    return this.context.ensureSources(projectId);
  }

  reloadSources(projectId: number): Promise<void> {
    return this.context.reloadSources(projectId);
  }

  reload(projectId: number): Promise<void> {
    return this.context.reload(projectId);
  }

  flush(projectId: number): Promise<void> {
    return this.context.flush(projectId);
  }

  selectUnit(projectId: number, unitId: string): void {
    this.context.selectUnit(projectId, unitId);
  }

  selectBlock(projectId: number, blockId: string | null): void {
    this.context.selectBlock(projectId, blockId);
  }

  gotoBlock(projectId: number, blockId: string): void {
    this.context.gotoBlock(projectId, blockId);
  }

  consumeFocus(projectId: number): ViewFocus {
    return this.context.consumeFocus(projectId);
  }

  setPreset(projectId: number, preset: ScriptPreset): void {
    const script = this.scriptOf(projectId);
    if (script) {
      const change: ScriptChange = { script: edit.setPreset(script, preset), view: { sel: null } };
      this.context.commit(projectId, change, { kind: 'script', unitId: null, progress: true });
    }
  }

  addUnit(projectId: number): ScriptUnit | null {
    const script = this.scriptOf(projectId);
    const project = this.projects.projectById(projectId);
    if (!script || !project || !script.cfg.freeUnits) {
      return null;
    }
    const total = this.novelChapters(project);
    const next = edit.addUnitWith(script, nextUnitChapters(script, total));
    const unit = next.units[next.units.length - 1];
    this.context.commit(
      projectId,
      { script: next, view: { unit: unit.id, sel: null } },
      { kind: 'script', unitId: null, progress: true },
    );
    void this.ensureSources(projectId);
    return unit;
  }

  setUnitTitle(projectId: number, title: string): void {
    const target = this.activeOf(projectId);
    const script = this.scriptOf(projectId);
    if (script && target && script.cfg.freeUnits) {
      const next = edit.setUnitTitle(script, target.id, title, stampNow());
      this.context.commit(projectId, { script: next, view: {} }, this.unitPersist(target.id));
    }
  }

  setUnitChapter(projectId: number, index: 0 | 1, value: number): void {
    const target = this.activeOf(projectId);
    const script = this.scriptOf(projectId);
    const project = this.projects.projectById(projectId);
    if (!script || !target || !project || !script.cfg.ranges) {
      return;
    }
    const max = this.chapterMax(project);
    const range = nextChapterRange(target.chs, index, value, max);
    const next = edit.setUnitChapters(script, target.id, range, stampNow());
    this.context.commit(projectId, { script: next, view: {} }, this.unitPersist(target.id));
    void this.ensureSources(projectId);
  }

  startWriting(projectId: number): string | null {
    const target = this.activeOf(projectId);
    const script = this.scriptOf(projectId);
    if (!script || !target) {
      return null;
    }
    const change = edit.startUnit(script, target.id, this.context.castOf(projectId), stampNow());
    this.context.commit(projectId, change, this.unitPersist(target.id));
    return change.view.sel ?? null;
  }

  addBlock(projectId: number, type: BlockType): string | null {
    const ctx = this.editable(projectId);
    if (!ctx || !ctx.script.cfg.types.includes(type)) {
      return null;
    }
    const blocks = ctx.unit.blocks ?? [];
    const selected = findBlock(ctx.unit, this.viewOf(projectId).sel);
    const after = selected ?? blocks[blocks.length - 1] ?? null;
    return this.applyInsert(projectId, ctx, after ? after.id : null, type);
  }

  insertAfter(projectId: number, blockId: string): string | null {
    const ctx = this.editable(projectId);
    const block = findBlock(ctx?.unit, blockId);
    if (!ctx || !block) {
      return null;
    }
    const type = edit.typeAfterEnter(ctx.script.cfg, block.type);
    return this.applyInsert(projectId, ctx, blockId, type);
  }

  insertBefore(projectId: number, blockId: string): string | null {
    const ctx = this.editable(projectId);
    const block = findBlock(ctx?.unit, blockId);
    if (!ctx || !block) {
      return null;
    }
    const change = edit.insertBlockBefore(
      ctx.script,
      ctx.unit.id,
      blockId,
      block.type,
      ctx.cast,
      stampNow(),
    );
    this.context.commit(projectId, change, this.unitPersist(ctx.unit.id));
    return change.view.sel ?? null;
  }

  removeBlock(projectId: number, blockId: string): void {
    const ctx = this.editable(projectId);
    if (ctx) {
      const change = edit.removeBlock(ctx.script, ctx.unit.id, blockId, stampNow());
      this.context.commit(projectId, change, this.unitPersist(ctx.unit.id));
    }
  }

  setBlockType(projectId: number, blockId: string, type: BlockType): void {
    const ctx = this.editable(projectId);
    if (ctx && ctx.script.cfg.types.includes(type)) {
      const change = edit.setBlockType(
        ctx.script,
        ctx.unit.id,
        blockId,
        type,
        ctx.cast,
        stampNow(),
      );
      this.context.commit(projectId, change, this.unitPersist(ctx.unit.id));
    }
  }

  cycleBlockType(projectId: number, blockId: string, backwards: boolean): void {
    const ctx = this.editable(projectId);
    const block = findBlock(ctx?.unit, blockId);
    if (ctx && block) {
      this.setBlockType(projectId, blockId, edit.cycleType(ctx.script.cfg, block.type, backwards));
    }
  }

  patchBlock(projectId: number, blockId: string, patch: BlockPatch): void {
    const ctx = this.editable(projectId);
    if (ctx) {
      const change = edit.patchBlock(ctx.script, ctx.unit.id, blockId, patch, stampNow());
      this.context.commit(projectId, change, this.unitPersist(ctx.unit.id));
    }
  }

  moveBlock(projectId: number, blockId: string, direction: MoveDirection): void {
    const ctx = this.editable(projectId);
    if (ctx) {
      const change = edit.moveBlock(ctx.script, ctx.unit.id, blockId, direction, stampNow());
      this.context.commit(projectId, change, this.unitPersist(ctx.unit.id));
    }
  }

  applyDefault(projectId: number): boolean {
    const ctx = this.editable(projectId, false);
    if (!ctx) {
      return false;
    }
    const next = edit.applyDefault(
      ctx.script,
      ctx.unit.id,
      this.activeSource(projectId),
      stampNow(),
    );
    if (!next) {
      return false;
    }
    this.context.commit(
      projectId,
      { script: next, view: { sel: null } },
      this.unitPersist(ctx.unit.id),
    );
    return true;
  }

  addCastMember(projectId: number, name: string): CastAddResult {
    return this.context.addCastMember(projectId, name);
  }

  renameCastMember(projectId: number, id: string, name: string): void {
    this.context.renameCastMember(projectId, id, name);
  }

  removeCastMember(projectId: number, id: string): boolean {
    return this.context.removeCastMember(projectId, id);
  }

  reset(): void {
    this.context.reset();
  }

  private applyInsert(
    projectId: number,
    ctx: Editable,
    afterId: string | null,
    type: BlockType,
  ): string | null {
    const change = edit.insertBlock(ctx.script, ctx.unit.id, afterId, type, ctx.cast, stampNow());
    this.context.commit(projectId, change, this.unitPersist(ctx.unit.id));
    return change.view.sel ?? null;
  }

  private unitPersist(unitId: string): ScriptingPersist {
    return { kind: 'unit', unitId, progress: true };
  }

  private editable(projectId: number, needBlocks = true): Editable | null {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    const unit = script ? activeUnit(script, this.viewOf(projectId).unit) : null;
    if (!project || !script || !unit) {
      return null;
    }
    if (needBlocks && !unit.blocks) {
      return null;
    }
    return { project, script, unit, cast: this.context.castOf(projectId) };
  }

  private activeOf(projectId: number): ScriptUnit | null {
    const script = this.scriptOf(projectId);
    return script && !script.choose ? activeUnit(script, this.viewOf(projectId).unit) : null;
  }

  private activeSource(projectId: number): ScriptSource | null {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    const target = this.activeOf(projectId);
    return project && script && target
      ? unitSource(target, this.chapterMap(project, script))
      : null;
  }

  private chapterMax(project: ProjectSummary): number {
    const total = this.novelChapters(project);
    return total || 99;
  }

  private chapterMap(
    project: ProjectSummary,
    script: Script,
  ): Record<number, SourceParagraph[] | null> {
    const map: Record<number, SourceParagraph[] | null> = {};
    if (project.novelId === null) {
      return map;
    }
    for (const unit of script.units) {
      for (const seq of chaptersOf(unit)) {
        map[seq] ??= this.paragraphsOf(project, project.novelId, seq);
      }
    }
    return map;
  }

  private paragraphsOf(
    project: ProjectSummary,
    novelId: number,
    seq: number,
  ): SourceParagraph[] | null {
    const translated = usesTranslation(project);
    const row = this.novels.chaptersOf(novelId).find((item) => item.seq === seq);
    const passages = row
      ? this.translation.of(novelId, targetOf(project)).chapters[row.id]?.passages
      : undefined;
    return chapterParagraphs({
      seq,
      originals: this.context.originalOf(novelId, seq),
      passages,
      translated,
    });
  }

  private novelChapters(project: ProjectSummary): number {
    return project.novelId === null ? 0 : this.novels.chaptersOf(project.novelId).length;
  }
}
