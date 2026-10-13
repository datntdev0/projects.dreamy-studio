import type { Locator, Page } from '@playwright/test';

export type AgentFeature = 'knowledge' | 'translation';

export class SettingsDialog {
  constructor(private readonly page: Page) {}

  get agentsNav(): Locator {
    return this.page.getByTestId('settings-nav-agents');
  }

  get claudeAccount(): Locator {
    return this.page.getByTestId('settings-agents-claude-account');
  }

  get claudeInstall(): Locator {
    return this.page.getByTestId('settings-agents-claude-install');
  }

  get close(): Locator {
    return this.root.getByTestId('dialog-close');
  }

  get claudeVersion(): Locator {
    return this.page.getByTestId('settings-agents-claude-version');
  }

  get featuresTab(): Locator {
    return this.page.getByTestId('tab-features');
  }

  get generalNav(): Locator {
    return this.page.getByTestId('settings-nav-general');
  }

  get interfaceTab(): Locator {
    return this.page.getByTestId('settings-general-tabs').getByTestId('tab-interface');
  }

  get railItem(): Locator {
    return this.page.getByTestId('railbar-settings');
  }

  get root(): Locator {
    return this.page.getByTestId('settings-dialog-panel');
  }

  get themeApplied(): Locator {
    return this.page.locator('html');
  }

  featureProvider(feature: AgentFeature): Locator {
    return this.featurePicker(feature).getByTestId('picker-trigger');
  }

  featureProviderOption(feature: AgentFeature, value: string): Locator {
    return this.featurePicker(feature)
      .getByTestId('picker-option')
      .and(this.page.locator(`[data-value="${value}"]`));
  }

  themeOption(label: string): Locator {
    return this.page.getByTestId('settings-general-theme').getByRole('button', { name: label });
  }

  private featurePicker(feature: AgentFeature): Locator {
    return this.page.getByTestId(`settings-agents-feature-${feature}-provider`);
  }
}
