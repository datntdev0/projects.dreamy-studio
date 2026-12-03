import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey, Translatable } from '@shared/language/language.models';
import { formatBytes } from '@shared/utils/format';

import { SetupGroupId, SetupItem, SetupItemId } from '../workspace.setup.models';
import { SetupItemState, SetupState } from '../workspace.setup.models';
import { durationText, errorKey, groupKey, groupsOf, isBusy } from '../workspace.setup.rules';
import { itemIcon, itemNameKey, itemPercent, itemRoleKey } from '../workspace.setup.rules';
import { receivedBytes, receivedOf, remainingSeconds } from '../workspace.setup.rules';
import { setupPercent, stateIcon, stateKey, titleKey, totalBytes } from '../workspace.setup.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workspace-setup-card',
  imports: [Button, Icon, CoreModule],
  templateUrl: './card.component.html',
  host: { 'data-testid': 'workspace-setup-card' },
})
export class WorkspaceSetupCard {
  readonly state = input.required<SetupState>();

  readonly retried = output<void>();
  readonly paused = output<void>();
  readonly resumed = output<void>();
  readonly continued = output<void>();
  readonly quit = output<void>();
  readonly offlineImported = output<void>();

  readonly status = computed(() => this.state().status);
  readonly busy = computed(() => isBusy(this.status()));
  readonly percent = computed(() => setupPercent(this.state()));
  readonly title = computed(() => titleKey(this.status()));
  readonly groups = computed(() => groupsOf(this.state().items));
  readonly totalText = computed(() => formatBytes(totalBytes(this.state().items)));
  readonly receivedText = computed(() => formatBytes(receivedBytes(this.state().items)));
  readonly speedText = computed(() => `${formatBytes(this.state().speed)}/s`);
  readonly eta = computed(() => this.etaOf(remainingSeconds(this.state())));
  readonly error = computed(() => this.errorOf(this.state()));

  groupKey(id: SetupGroupId): LanguageKey {
    return groupKey(id);
  }

  itemIcon(id: SetupItemId): string {
    return itemIcon(id);
  }

  itemNameKey(id: SetupItemId): LanguageKey {
    return itemNameKey(id);
  }

  itemRoleKey(id: SetupItemId): LanguageKey {
    return itemRoleKey(id);
  }

  stateIcon(state: SetupItemState): string {
    return stateIcon(state);
  }

  stateKey(state: SetupItemState): LanguageKey {
    return stateKey(state);
  }

  itemPercent(item: SetupItem): number {
    return itemPercent(item);
  }

  itemBytes(item: SetupItem): string {
    return `${formatBytes(receivedOf(item))} / ${formatBytes(item.total)}`;
  }

  private etaOf(seconds: number | null): Translatable | null {
    return seconds === null ? null : durationText(seconds);
  }

  private errorOf(state: SetupState): LanguageKey | null {
    return state.error ? errorKey(state.error) : null;
  }
}
