import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { defaultChoiceKind, isSourced, needsSource } from '../scripting.choices';
import { resetChoicesOf, ScriptingChoice } from '../scripting.choices';
import { ScriptingChoiceKind, ScriptingChoiceRunner } from '../scripting.choices';
import { ScriptingLabels } from '../scripting.labels';
import { ScriptContext } from '../scripting.models';
import { ScriptingDialogBase } from './dialog.base';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-reset-dialog',
  imports: [Button, Icon, CoreModule],
  templateUrl: './reset.dialog.html',
  host: { 'data-testid': 'scripting-reset-dialog' },
})
export class ScriptingResetDialog extends ScriptingDialogBase {
  private readonly runner = inject(ScriptingChoiceRunner);
  private readonly labels = inject(ScriptingLabels);

  readonly picked = signal<ScriptingChoiceKind | null>(null);
  readonly choices = computed(this.buildChoices.bind(this));
  readonly warnKey = computed(this.buildWarnKey.bind(this));
  readonly hasSource = computed(this.buildHasSource.bind(this));
  readonly selected = computed(this.buildSelected.bind(this));
  readonly heading = computed(this.buildHeading.bind(this));
  readonly blocks = computed(this.buildBlocks.bind(this));

  constructor() {
    super('reset');
  }

  isDisabled(choice: ScriptingChoice): boolean {
    const ctx = this.ctx();
    return ctx !== null && needsSource(choice.kind, ctx.config) && !this.hasSource();
  }

  pick(choice: ScriptingChoice): void {
    if (!this.isDisabled(choice)) {
      this.picked.set(choice.kind);
    }
  }

  override close(): void {
    this.picked.set(null);
    super.close();
  }

  confirm(): void {
    const projectId = this.projectId();
    if (projectId === null) {
      return;
    }
    const kind = this.selected();
    this.close();
    this.runner.run(projectId, kind);
  }

  protected override admits(ctx: ScriptContext): boolean {
    return Boolean(ctx.unit?.blocks);
  }

  private buildChoices(): ScriptingChoice[] {
    const ctx = this.ctx();
    return ctx ? resetChoicesOf(ctx.config) : [];
  }

  private buildWarnKey(): LanguageKey {
    const ctx = this.ctx();
    return ctx && isSourced(ctx.config)
      ? 'scripting.dialog.reset.warn'
      : 'scripting.dialog.reset.warn.plain';
  }

  private buildHasSource(): boolean {
    return (this.ctx()?.source?.list.length ?? 0) > 0;
  }

  private buildSelected(): ScriptingChoiceKind {
    const picked = this.picked();
    if (picked !== null) {
      return picked;
    }
    const ctx = this.ctx();
    return ctx ? defaultChoiceKind(ctx.config, this.hasSource()) : 'start';
  }

  private buildHeading(): string {
    const ctx = this.ctx();
    const unit = ctx?.unit;
    return ctx && unit ? this.labels.unitTitle(ctx.config, unit.no, unit.title) : '';
  }

  private buildBlocks(): number {
    return this.ctx()?.unit?.blocks?.length ?? 0;
  }
}
