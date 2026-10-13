import { expect, test } from '@playwright/test';

import { useAppScope } from '../scripts/session.ts';

const MOCK_ACCOUNT = 'mock.agent@example.com';
const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Settings journey', () => {
  const scope = useAppScope();

  test('enters a workspace and opens the settings', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('settings');
    });

    await test.step('opens the settings dialog', async () => {
      await scope.ui.settings.railItem.click();

      await expect(scope.ui.settings.root).toBeVisible();
    });
  });

  test('switches the interface theme', async () => {
    await test.step('opens the interface tab of the general settings', async () => {
      await scope.ui.settings.generalNav.click();
      await scope.ui.settings.interfaceTab.click();

      await expect(scope.ui.settings.themeOption('Light')).toBeVisible();
    });

    await test.step('applies the light theme', async () => {
      await scope.ui.settings.themeOption('Light').click();

      await expect(scope.ui.settings.themeApplied).toHaveAttribute('data-theme', 'light');
      await expect(scope.ui.settings.themeOption('Light')).toHaveAttribute('aria-pressed', 'true');
    });

    await test.step('applies the dark theme again', async () => {
      await scope.ui.settings.themeOption('Dark').click();

      await expect(scope.ui.settings.themeApplied).toHaveAttribute('data-theme', 'dark');
      await expect(scope.ui.settings.themeOption('Dark')).toHaveAttribute('aria-pressed', 'true');
    });
  });

  test('downloads the claude agent CLI', async () => {
    await test.step('offers the download before it is installed', async () => {
      await scope.ui.settings.agentsNav.click();

      await expect(scope.ui.settings.claudeInstall).toBeVisible();
    });

    await test.step('installs it and shows the signed-in account', async () => {
      await scope.ui.settings.claudeInstall.click();

      await expect(scope.ui.settings.claudeAccount).toHaveText(MOCK_ACCOUNT);
      await expect(scope.ui.settings.claudeVersion).toContainText('2.1.332');
      await expect(scope.ui.settings.claudeInstall).toBeHidden();
    });
  });
});
