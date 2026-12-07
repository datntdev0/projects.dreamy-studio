import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { effect, inject, signal } from '@angular/core';
import { untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { LookbookDialogsService, LookbookImportState } from '../lookbook.dialogs.service';
import { KbSubject } from '../lookbook.models';
import { candidatesOf } from '../lookbook.rules';
import { LookbookService } from '../lookbook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-import-dialog',
  host: { 'data-testid': 'lookbook-import-dialog', class: 'contents' },
  imports: [Button, Icon, CoreModule],
  templateUrl: './import.dialog.html',
})
export class LookbookImportDialog {
  private readonly lookbook = inject(LookbookService);
  private readonly dialogs = inject(LookbookDialogsService);

  readonly state = computed(this.buildState.bind(this));
  readonly candidates = computed(this.buildCandidates.bind(this));
  readonly picked = signal<string[]>([]);
  readonly allPicked = computed(this.buildAllPicked.bind(this));

  constructor() {
    effect(this.syncPicked.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  isPicked(subject: KbSubject): boolean {
    return this.picked().includes(subject.kbId);
  }

  toggle(subject: KbSubject): void {
    const rest = this.picked().filter((kbId) => kbId !== subject.kbId);
    this.picked.set(this.isPicked(subject) ? rest : [...rest, subject.kbId]);
  }

  toggleAll(): void {
    this.picked.set(this.allPicked() ? [] : this.candidates().map((subject) => subject.kbId));
  }

  confirm(): void {
    const state = this.state();
    if (state) {
      this.lookbook.importSubjects(state.projectId, this.picked());
      this.close();
    }
  }

  private buildState(): LookbookImportState | null {
    return this.dialogs.import();
  }

  private buildCandidates(): KbSubject[] {
    const state = this.state();
    if (!state) {
      return [];
    }
    const book = this.lookbook.bookOf(state.projectId);
    return candidatesOf(book, this.lookbook.subjectsOf(state.projectId), state.kind);
  }

  private buildAllPicked(): boolean {
    const total = this.candidates().length;
    return total > 0 && this.picked().length === total;
  }

  private syncPicked(): void {
    const open = this.state() !== null;
    untracked(this.resetPicked.bind(this, open));
  }

  private resetPicked(open: boolean): void {
    this.picked.set(open ? this.candidates().map((subject) => subject.kbId) : []);
  }
}
