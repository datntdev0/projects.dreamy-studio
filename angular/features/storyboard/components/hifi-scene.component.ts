import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { HifiContext, HifiDisplayStatus, HifiRow } from '../storyboard.hifi.models';
import { HifiRefSlot, HifiSceneView } from '../storyboard.hifi.models';
import { HIFI_ROLE_KEYS, HIFI_STATUS, HifiStatusMeta } from '../storyboard.hifi.rules';
import { isHifiActive } from '../storyboard.hifi.rules';
import { StoryboardHifiService } from '../storyboard.hifi.service';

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

  select(row: HifiRow): void {
    this.hifi.selectFrame(this.ctx().projectId, this.selected(row) ? null : row.key);
  }

  run(): void {
    void this.hifi.runScene(this.ctx().projectId, this.view().scene.id);
  }

  pendingCount(): number {
    return this.view().progress.pending;
  }
}
