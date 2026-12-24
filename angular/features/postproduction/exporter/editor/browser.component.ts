import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Resizer } from '@components/resizer';
import { TabOption, Tabs } from '@components/tabs';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { ExporterBrowserTab } from '../exporter.models';
import { BROWSER_TABS, browserTabKey } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { ExporterEditorBin } from './bin.component';
import { ExporterEditorSequences } from './sequences.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-browser',
  host: { 'data-testid': 'exporter-editor-browser', class: 'exp-browser' },
  imports: [CoreModule, ExporterEditorBin, ExporterEditorSequences, Resizer, Tabs],
  templateUrl: './browser.component.html',
})
export class ExporterEditorBrowser {
  private readonly exporter = inject(ExporterService);
  private readonly language = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly limits = this.exporter.binLimits;
  readonly tab = computed(this.buildTab.bind(this));
  readonly tabs = computed(this.buildTabs.bind(this));
  readonly width = this.exporter.binWidth;

  select(tab: string): void {
    this.exporter.patchView(this.projectId(), { browserTab: tab as ExporterBrowserTab });
  }

  private buildTab(): ExporterBrowserTab {
    return this.exporter.viewOf(this.projectId()).browserTab;
  }

  private buildTabs(): TabOption[] {
    return BROWSER_TABS.map(this.optionOf.bind(this));
  }

  private optionOf(tab: ExporterBrowserTab): TabOption {
    return { value: tab, label: this.language.translate(browserTabKey(tab)) };
  }
}
