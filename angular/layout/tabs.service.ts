import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { moduleIcon } from '@features/project/project.rules';
import { ProjectModuleId } from '@services/models/project.models';
import { ProjectCatalogService } from '@services/project-catalog.service';
import { WorkspaceContextService } from '@services/workspace-context.service';

import { COLLECTIONS_TAB, collectionTab, collectionTabId, EditorTab } from './layout.models';
import { HOME_TAB, HOME_TAB_ID, IMAGES_TAB, moduleTab, moduleTabId } from './layout.models';
import {
  NOVEL_TOOL_KINDS,
  NOVELS_TAB,
  novelTab,
  novelTabId,
  NovelToolKind,
  novelToolTab,
} from './layout.models';
import { novelToolTabId, PIPELINES_TAB, PROJECTS_TAB, projectTab } from './layout.models';
import { projectTabId, PROMPTS_TAB } from './layout.models';
import { SOUNDS_TAB, VIDEOS_TAB, VOICES_TAB } from './layout.models';

function indexOfTab(tabs: EditorTab[], id: string): number {
  for (let index = 0; index < tabs.length; index++) {
    if (tabs[index].id === id) {
      return index;
    }
  }
  return -1;
}

function countFixed(tabs: EditorTab[]): number {
  return tabs.filter((tab) => !tab.closable).length;
}

function isProjectTab(tab: EditorTab, projectId: number): boolean {
  return (tab.kind === 'project' || tab.kind === 'module') && tab.projectId === projectId;
}

export type TabReopenListener = (tab: EditorTab) => void;

@Injectable({ providedIn: 'root' })
export class TabsService {
  private readonly workspace = inject(WorkspaceContextService);
  private readonly catalog = inject(ProjectCatalogService);
  private readonly workspacePath = computed(this.currentPath.bind(this));
  private readonly closedIds = new Set<string>();
  private readonly reopenListeners: TabReopenListener[] = [];

  readonly tabs = signal<EditorTab[]>([HOME_TAB]);
  readonly activeId = signal<string>(HOME_TAB_ID);
  readonly active = computed(this.findActive.bind(this));

  constructor() {
    effect(this.clearOnWorkspaceChange.bind(this));
  }

  onReopen(listener: TabReopenListener): void {
    this.reopenListeners.push(listener);
  }

  isActive(id: string): boolean {
    return this.activeId() === id;
  }

  openHome(): void {
    this.activate(HOME_TAB_ID);
  }

  openNovels(): void {
    this.open(NOVELS_TAB);
  }

  openProjects(): void {
    this.open(PROJECTS_TAB);
  }

  openImages(): void {
    this.open(IMAGES_TAB);
  }

  openSounds(): void {
    this.open(SOUNDS_TAB);
  }

  openVideos(): void {
    this.open(VIDEOS_TAB);
  }

  openPrompts(): void {
    this.open(PROMPTS_TAB);
  }

  openVoices(): void {
    this.open(VOICES_TAB);
  }

  openCollections(): void {
    this.open(COLLECTIONS_TAB);
  }

  openPipelines(): void {
    this.open(PIPELINES_TAB);
  }

  openCollection(id: number, name: string): void {
    const tabId = collectionTabId(id);
    if (indexOfTab(this.tabs(), tabId) >= 0) {
      this.renameCollection(id, name);
      this.activate(tabId);
      return;
    }
    this.open(collectionTab(id, name));
  }

  renameCollection(id: number, name: string): void {
    const tabs = [...this.tabs()];
    const index = indexOfTab(tabs, collectionTabId(id));
    if (index < 0) return;
    tabs[index] = { ...tabs[index], title: name };
    this.tabs.set(tabs);
  }

  closeCollection(id: number): void {
    this.close(collectionTabId(id));
  }

  openProject(id: number, title: string, icon = 'folder'): void {
    const tabId = projectTabId(id);
    if (indexOfTab(this.tabs(), tabId) >= 0) {
      this.renameProject(id, title);
      this.activate(tabId);
      return;
    }
    this.open(projectTab(id, title, icon));
  }

  openModule(projectId: number, projectName: string, moduleId: ProjectModuleId): void {
    const tabId = moduleTabId(projectId, moduleId);
    if (indexOfTab(this.tabs(), tabId) >= 0) {
      this.renameProject(projectId, projectName);
      this.activate(tabId);
      return;
    }
    this.open(
      moduleTab(projectId, moduleId, projectName, moduleIcon(this.catalog.catalog(), moduleId)),
    );
  }

  openNovel(novelId: number, title: string): void {
    const id = novelTabId(novelId);
    if (indexOfTab(this.tabs(), id) >= 0) {
      this.renameNovel(novelId, title);
      this.activate(id);
      return;
    }
    this.open(novelTab(novelId, title));
  }

  openNovelTool(kind: NovelToolKind, novelId: number, title: string): void {
    const id = novelToolTabId(kind, novelId);
    if (indexOfTab(this.tabs(), id) >= 0) {
      this.renameNovel(novelId, title);
      this.activate(id);
      return;
    }
    this.open(novelToolTab(kind, novelId, title));
  }

  renameNovel(novelId: number, title: string): void {
    const ids = [
      novelTabId(novelId),
      ...NOVEL_TOOL_KINDS.map((kind) => novelToolTabId(kind, novelId)),
    ];
    const tabs = [...this.tabs()];
    for (const id of ids) {
      const index = indexOfTab(tabs, id);
      if (index >= 0) {
        tabs[index] = { ...tabs[index], title };
      }
    }
    this.tabs.set(tabs);
  }

  renameProject(id: number, title: string): void {
    const tabs = [...this.tabs()];
    for (let index = 0; index < tabs.length; index++) {
      if (isProjectTab(tabs[index], id)) {
        tabs[index] = { ...tabs[index], title };
      }
    }
    this.tabs.set(tabs);
  }

  activate(id: string): void {
    if (indexOfTab(this.tabs(), id) >= 0) {
      this.activeId.set(id);
    }
  }

  close(id: string): void {
    const tabs = this.tabs();
    const index = indexOfTab(tabs, id);
    if (index < 0 || !tabs[index].closable) {
      return;
    }
    const next = [...tabs];
    next.splice(index, 1);
    this.closedIds.add(id);
    this.tabs.set(next);
    if (this.activeId() === id) {
      this.activeId.set(next[Math.min(index, next.length - 1)].id);
    }
  }

  closeAll(): void {
    this.retain((tab) => !tab.closable, HOME_TAB_ID);
  }

  closeOthers(id: string): void {
    this.retain((tab) => !tab.closable || tab.id === id, id);
  }

  move(id: string, target: number): void {
    const tabs = this.tabs();
    const index = indexOfTab(tabs, id);
    if (index < 0 || !tabs[index].closable) {
      return;
    }
    const next = [...tabs];
    const [tab] = next.splice(index, 1);
    const position = Math.max(countFixed(next), Math.min(target, next.length));
    if (position !== index) {
      next.splice(position, 0, tab);
      this.tabs.set(next);
    }
  }

  closeNovel(novelId: number): void {
    this.close(novelTabId(novelId));
    for (const kind of NOVEL_TOOL_KINDS) {
      this.close(novelToolTabId(kind, novelId));
    }
  }

  closeNovels(novelIds: number[]): void {
    for (const novelId of novelIds) {
      this.closeNovel(novelId);
    }
  }

  closeModule(projectId: number, moduleId: ProjectModuleId): void {
    this.close(moduleTabId(projectId, moduleId));
  }

  closeProject(id: number): void {
    for (const tab of this.tabs()) {
      if (tab.kind === 'module' && tab.projectId === id) {
        this.close(tab.id);
      }
    }
    this.close(projectTabId(id));
  }

  closeProjects(ids: number[]): void {
    for (const id of ids) {
      this.closeProject(id);
    }
  }

  reset(): void {
    this.closedIds.clear();
    this.tabs.set([HOME_TAB]);
    this.activeId.set(HOME_TAB_ID);
  }

  private open(tab: EditorTab): void {
    if (indexOfTab(this.tabs(), tab.id) < 0) {
      this.notifyReopen(tab);
      this.tabs.set([...this.tabs(), tab]);
    }
    this.activeId.set(tab.id);
  }

  private retain(keep: (tab: EditorTab) => boolean, fallbackId: string): void {
    const kept: EditorTab[] = [];
    for (const tab of this.tabs()) {
      if (keep(tab)) {
        kept.push(tab);
      } else {
        this.closedIds.add(tab.id);
      }
    }
    this.tabs.set(kept);
    if (indexOfTab(kept, this.activeId()) < 0) {
      this.activate(fallbackId);
    }
  }

  private notifyReopen(tab: EditorTab): void {
    if (!this.closedIds.delete(tab.id)) {
      return;
    }
    for (const listener of this.reopenListeners) {
      listener(tab);
    }
  }

  private findActive(): EditorTab {
    const tabs = this.tabs();
    return tabs[indexOfTab(tabs, this.activeId())] ?? HOME_TAB;
  }

  private currentPath(): string | null {
    return this.workspace.current()?.path ?? null;
  }

  private clearOnWorkspaceChange(): void {
    this.workspacePath();
    this.reset();
  }
}
