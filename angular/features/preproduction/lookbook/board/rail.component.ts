import { ChangeDetectionStrategy, Component, effect } from '@angular/core';
import { ElementRef, inject, input } from '@angular/core';
import { signal, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { UnitRailService } from '@layout/unit-rail.service';
import { CoreModule } from '@shared/core.module';

import { LookbookImagePipe } from '../_components/image.pipe';
import { commitInlineName } from '../lookbook.board';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookContext, LookbookEntry, LookbookGroup } from '../lookbook.models';
import { coverOf, isReady, readyCount } from '../lookbook.rules';
import { LookbookService } from '../lookbook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-board-rail',
  host: { 'data-testid': 'lookbook-board-rail', class: 'contents' },
  imports: [Icon, Resizer, CoreModule, LookbookImagePipe],
  templateUrl: './rail.component.html',
})
export class LookbookBoardRail {
  private readonly lookbook = inject(LookbookService);
  private readonly dialogs = inject(LookbookDialogsService);
  private readonly groupInput = viewChild<ElementRef<HTMLInputElement>>('groupInput');
  protected readonly rail = inject(UnitRailService);

  readonly ctx = input.required<LookbookContext>();
  readonly renamingId = signal<string | null>(null);
  readonly coverOf = coverOf;
  readonly isReady = isReady;
  readonly readyCount = readyCount;

  constructor() {
    effect(this.focusGroupInput.bind(this));
  }

  select(entry: LookbookEntry): void {
    this.lookbook.selectEntry(this.ctx().projectId, entry.id);
  }

  addGroup(): void {
    const { projectId, kind } = this.ctx();
    const id = this.lookbook.addGroup(projectId, kind.id);
    this.renamingId.set(id);
  }

  startRename(group: LookbookGroup): void {
    this.renamingId.set(group.id);
  }

  commitRename(group: LookbookGroup, input: HTMLInputElement): void {
    if (this.renamingId() !== group.id) {
      return;
    }
    this.renamingId.set(null);
    const name = commitInlineName(input, group.name);
    if (name) {
      this.lookbook.renameGroup(this.ctx().projectId, group.id, name);
    }
  }

  cancelRename(): void {
    this.renamingId.set(null);
  }

  removeGroup(group: LookbookGroup): void {
    this.lookbook.removeGroup(this.ctx().projectId, group.id);
  }

  importFromKnowledge(): void {
    this.dialogs.openImport({ projectId: this.ctx().projectId, kind: this.ctx().kind.id });
  }

  createManually(): void {
    this.lookbook.addEntry(this.ctx().projectId, this.ctx().kind.id);
  }

  private focusGroupInput(): void {
    const input = this.groupInput()?.nativeElement;
    input?.focus();
    input?.select();
  }
}
