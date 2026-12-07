import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Badge } from '@components/badge';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { CoreModule } from '@shared/core.module';

import { SettingsChoiceLabels, SettingsChoiceUsageLabels } from '../settings.models';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-choice-rows',
  imports: [Badge, Icon, CoreModule, Picker],
  templateUrl: './choice-rows.component.html',
  host: { 'data-testid': 'settings-choice-rows', class: 'contents' },
})
export class SettingsChoiceRows {
  readonly testPrefix = input.required<string>();
  readonly itemKey = input.required<string>();
  readonly labels = input.required<SettingsChoiceLabels>();
  readonly usageLabels = input<SettingsChoiceUsageLabels | null>(null);
  readonly options = input<PickerOption[]>([]);
  readonly value = input.required<string>();
  readonly name = input('');
  readonly editable = input(false);
  readonly inUse = input(false);
  readonly picked = output<string>();
  readonly used = output<void>();
  readonly duplicated = output<void>();
  readonly renamed = output<string>();
  readonly removed = output<void>();
  readonly renamingId = signal<string | null>(null);
  readonly renaming = computed(this.buildRenaming.bind(this));

  startRename(): void {
    this.renamingId.set(this.value());
  }

  commitRename(name: string): void {
    if (this.renaming()) {
      this.renamed.emit(name);
    }
    this.renamingId.set(null);
  }

  cancelRename(): void {
    this.renamingId.set(null);
  }

  remove(): void {
    this.renamingId.set(null);
    this.removed.emit();
  }

  private buildRenaming(): boolean {
    return this.editable() && this.renamingId() === this.value();
  }
}
