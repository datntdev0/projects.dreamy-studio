import { inject, Injectable } from '@angular/core';
import { ScriptUnit } from '@services/models/scripting.models';
import { DialogItem } from '@shared/dialogs/dialog.models';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { ScriptingLabels } from './scripting.labels';
import { ScriptContext } from './scripting.models';
import { ScriptingService } from './scripting.service';

@Injectable({ providedIn: 'root' })
export class ScriptingConfirmService {
  private readonly dialogs = inject(DialogService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly labels = inject(ScriptingLabels);
  private readonly scripting = inject(ScriptingService);

  deleteUnit(ctx: ScriptContext): Promise<boolean> {
    const unit = ctx.unit;
    if (!unit || !this.scripting.canRemoveUnit(ctx.projectId)) {
      return Promise.resolve(false);
    }
    const name = this.labels.unitLower(ctx.config);
    return this.dialogs.ask({
      title: this.languageService.translate('scripting.unit.delete.title', { unit: name }),
      eyebrow: this.labels.unit(ctx.config),
      closeLabel: this.languageService.translate('common.closeEsc'),
      items: [this.toItem(ctx, unit)],
      warning: this.languageService.translate('scripting.unit.delete.warning', { unit: name }),
      confirmLabel: this.languageService.translate('common.delete'),
      confirmIcon: 'trash',
      cancelLabel: this.languageService.translate('common.cancel'),
      tone: 'danger',
      onConfirm: this.removeUnit.bind(this, ctx, unit),
    });
  }

  private async removeUnit(ctx: ScriptContext, unit: ScriptUnit): Promise<void> {
    if (this.scripting.removeUnit(ctx.projectId)) {
      const message = this.languageService.translate('scripting.unit.delete.done', {
        name: this.labels.unitTitle(ctx.config, unit.no, unit.title),
      });
      this.toasts.show(message, 'info');
    }
  }

  private toItem(ctx: ScriptContext, unit: ScriptUnit): DialogItem {
    const row = ctx.rail.find((entry) => entry.unit.id === unit.id);
    return {
      name: this.labels.unitTitle(ctx.config, unit.no, unit.title),
      meta: row ? this.labels.railMeta(row, ctx.config) : undefined,
      icon: 'page',
    };
  }
}
