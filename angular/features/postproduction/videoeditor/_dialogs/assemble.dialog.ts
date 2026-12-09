import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderMedia, EncoderUnit } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { EncoderDialogsService } from '../encoder.dialogs.service';
import { EncoderNarrationGroup } from '../encoder.models';
import { defaultNarration, groupByLabel, narrationOf } from '../encoder.rules';
import { EncoderService } from '../encoder.service';

function hasFrames(unit: EncoderUnit): boolean {
  return unit.frames > 0;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-assemble-dialog',
  host: { 'data-testid': 'encoder-assemble-dialog' },
  imports: [Icon, CoreModule],
  templateUrl: './assemble.dialog.html',
})
export class EncoderAssembleDialog {
  private readonly encoder = inject(EncoderService);
  private readonly dialogs = inject(EncoderDialogsService);
  private readonly unitChoice = signal<string | null>(null);
  private readonly narrationChoice = signal<string | null | undefined>(undefined);

  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly replaces = computed(this.buildReplaces.bind(this));
  readonly units = computed(this.buildUnits.bind(this));
  readonly unit = computed(this.buildUnit.bind(this));
  readonly narrations = computed(this.buildNarrations.bind(this));
  readonly narrationGroups = computed(this.buildNarrationGroups.bind(this));
  readonly narrationId = computed(this.buildNarrationId.bind(this));
  readonly canSubmit = computed(this.buildCanSubmit.bind(this));
  readonly loading = this.encoder.loading;

  constructor() {
    effect(this.syncOpen.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  pickUnit(event: Event): void {
    this.unitChoice.set(fieldValue(event));
    this.narrationChoice.set(undefined);
  }

  pickNarration(event: Event): void {
    this.narrationChoice.set(fieldValue(event) || null);
  }

  submit(): void {
    const projectId = this.projectId();
    const unit = this.unit();
    if (projectId === null || !unit || !this.canSubmit()) {
      return;
    }
    void this.encoder.assemble(projectId, {
      unitId: unit.id,
      narrationMediaId: this.narrationId(),
    });
    this.close();
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('assemble');
  }

  private buildReplaces(): boolean {
    const projectId = this.projectId();
    return projectId !== null && this.encoder.timelineOf(projectId) !== null;
  }

  private buildUnits(): EncoderUnit[] {
    const projectId = this.projectId();
    return projectId === null ? [] : this.encoder.unitsOf(projectId);
  }

  private buildUnit(): EncoderUnit | null {
    const units = this.units();
    const chosen = units.find(this.isChosen.bind(this));
    return chosen ?? units.find(hasFrames) ?? units[0] ?? null;
  }

  private isChosen(unit: EncoderUnit): boolean {
    return unit.id === this.unitChoice();
  }

  private buildNarrations(): EncoderMedia[] {
    const projectId = this.projectId();
    return projectId === null ? [] : narrationOf(this.encoder.catalogOf(projectId));
  }

  private buildNarrationGroups(): EncoderNarrationGroup[] {
    return groupByLabel(this.narrations());
  }

  private buildNarrationId(): string | null {
    const choice = this.narrationChoice();
    const unit = this.unit();
    if (choice !== undefined) {
      return choice;
    }
    return unit ? defaultNarration(unit, this.narrations()) : null;
  }

  private buildCanSubmit(): boolean {
    const unit = this.unit();
    return !!unit && (unit.frames > 0 || this.narrationId() !== null) && !this.loading();
  }

  private syncOpen(): void {
    const projectId = this.projectId();
    untracked(this.openFor.bind(this, projectId));
  }

  private openFor(projectId: number | null): void {
    this.unitChoice.set(null);
    this.narrationChoice.set(undefined);
    if (projectId !== null) {
      void this.encoder.loadAssembleOptions(projectId);
    }
  }
}
