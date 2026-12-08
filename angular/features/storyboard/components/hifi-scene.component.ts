import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { HifiContext, HifiDisplayStatus, HifiLookRow, HifiRow } from '../storyboard.hifi.models';
import { HifiRefSlot, HifiSceneView } from '../storyboard.hifi.models';
import { HIFI_ROLE_KEYS, HIFI_STATUS, HifiStatusMeta } from '../storyboard.hifi.rules';
import { isHifiActive } from '../storyboard.hifi.rules';
import { variantById } from '../storyboard.hifi.rules';
import { StoryboardHifiService } from '../storyboard.hifi.service';

function selectValue(event: Event): string | null {
  const target = event.target;
  return target instanceof HTMLSelectElement && target.value ? target.value : null;
}

const CAST_PREFIX = 'cast';

function resetSelect(event: Event): void {
  if (event.target instanceof HTMLSelectElement) {
    event.target.value = '';
  }
}

function splitAsset(value: string): [string, string] {
  const at = value.indexOf(':');
  return [value.slice(0, at), value.slice(at + 1)];
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-hifi-scene',
  host: { 'data-testid': 'storyboard-hifi-scene', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './hifi-scene.component.html',
})
export class StoryboardHifiScene {
  private readonly hifi = inject(StoryboardHifiService);

  readonly ctx = input.required<HifiContext>();
  readonly view = input.required<HifiSceneView>();
  readonly roleKeys = HIFI_ROLE_KEYS;

  meta(status: HifiDisplayStatus): HifiStatusMeta {
    return HIFI_STATUS[status];
  }

  active(row: HifiRow): boolean {
    return isHifiActive(row.state.status);
  }

  selected(row: HifiRow): boolean {
    return this.ctx().selection?.row.key === row.key;
  }

  frameUrl(row: HifiRow): string {
    return this.hifi.imageUrl(row.frame.path);
  }

  renderUrl(row: HifiRow): string {
    return row.render ? this.hifi.imageUrl(row.render.path) : '';
  }

  refUrl(slot: HifiRefSlot): string {
    return this.hifi.refUrl(slot);
  }

  inheritedName(look: HifiLookRow): string | null {
    const variant = look.entry && look.inherited ? variantById(look.entry, look.inherited) : null;
    return variant?.name ?? null;
  }

  select(row: HifiRow): void {
    this.hifi.selectFrame(this.ctx().projectId, this.selected(row) ? null : row.key);
  }

  run(): void {
    void this.hifi.runScene(this.ctx().projectId, this.view().scene.id);
  }

  assignLook(look: HifiLookRow, event: Event): void {
    const projectId = this.ctx().projectId;
    this.hifi.assignLook(projectId, this.view().scene.id, look.member.kbId, selectValue(event));
  }

  quickAssign(entryKb: string, variantId: string): void {
    this.hifi.assignLook(this.ctx().projectId, this.view().scene.id, entryKb, variantId);
  }

  assignLocation(event: Event): void {
    this.hifi.assignLocation(this.ctx().projectId, this.view().scene.id, selectValue(event));
  }

  assignLocationVariant(event: Event): void {
    const value = selectValue(event);
    this.hifi.assignLocationVariant(this.ctx().projectId, this.view().scene.id, value);
  }

  toggleCast(kbId: string): void {
    const view = this.view();
    this.hifi.toggleSceneCast(this.ctx().projectId, view.scene.id, kbId, view.castIds);
  }

  resetCast(): void {
    this.hifi.resetSceneCast(this.ctx().projectId, this.view().scene.id);
  }

  toggleProp(entryId: string): void {
    this.hifi.toggleProp(this.ctx().projectId, this.view().scene.id, entryId);
  }

  addAsset(event: Event): void {
    const value = selectValue(event);
    resetSelect(event);
    if (!value) {
      return;
    }
    const [kind, id] = splitAsset(value);
    if (kind === CAST_PREFIX) {
      this.toggleCast(id);
    } else {
      this.toggleProp(id);
    }
  }

  ambiguousLooks(row: HifiRow): HifiLookRow[] {
    const ids = row.resolution.issues
      .filter((issue) => issue.code === 'ambiguous')
      .map((issue) => issue.entryId);
    return this.view().looks.filter((look) => look.entry && ids.includes(look.entry.id));
  }

  pendingCount(): number {
    return this.view().progress.pending;
  }
}
