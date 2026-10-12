import type { Page } from '@playwright/test';

interface PickerWindow {
  __folderAnswers?: string[];
}

function installFolderPick(): void {
  const scope = window as unknown as PickerWindow;
  if (scope.__folderAnswers) {
    return;
  }
  scope.__folderAnswers = [];
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.hostname !== 'ipc.localhost' || url.pathname !== '/folder_pick') {
      return original(input, init);
    }
    const answer = scope.__folderAnswers?.shift() ?? null;
    const headers = { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' };
    return Promise.resolve(new Response(JSON.stringify(answer), { headers }));
  };
}

function pushFolder(folder: string): void {
  (window as unknown as PickerWindow).__folderAnswers?.push(folder);
}

export class FolderPicker {
  constructor(private readonly page: Page) {}

  async answer(folder: string): Promise<void> {
    await this.page.evaluate(installFolderPick);
    await this.page.evaluate(pushFolder, folder);
  }
}
