import type { Page } from '@playwright/test';

interface PickAnswer {
  command: string;
  value: unknown;
}

interface PickerWindow {
  __pickAnswers?: Record<string, unknown[]>;
}

const FOLDER_COMMAND = 'folder_pick';
const IMAGE_COMMAND = 'library_image_pick';
const PACKAGE_COMMAND = 'novel_package_pick';
const PICK_COMMANDS = [FOLDER_COMMAND, IMAGE_COMMAND, PACKAGE_COMMAND];

function installPicks(commands: string[]): void {
  const scope = window as unknown as PickerWindow;
  if (scope.__pickAnswers) {
    return;
  }
  const answers = Object.fromEntries(commands.map((command) => [command, [] as unknown[]]));
  scope.__pickAnswers = answers;
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    const command = url.pathname.slice(1);
    const queue = url.hostname === 'ipc.localhost' ? answers[command] : undefined;
    if (queue === undefined) {
      return original(input, init);
    }
    const answer = queue.shift() ?? null;
    const headers = { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' };
    return Promise.resolve(new Response(JSON.stringify(answer), { headers }));
  };
}

function pushAnswer(answer: PickAnswer): void {
  const answers = (window as unknown as PickerWindow).__pickAnswers;
  if (answers) {
    answers[answer.command]?.push(answer.value);
  }
}

class NativePicker<T = string> {
  constructor(
    private readonly page: Page,
    private readonly command: string,
  ) {}

  async answer(value: T): Promise<void> {
    await this.page.evaluate(installPicks, PICK_COMMANDS);
    await this.page.evaluate(pushAnswer, { command: this.command, value });
  }
}

export class FolderPicker extends NativePicker {
  constructor(page: Page) {
    super(page, FOLDER_COMMAND);
  }
}

export class ImagePicker extends NativePicker<string[]> {
  constructor(page: Page) {
    super(page, IMAGE_COMMAND);
  }
}

export class PackagePicker extends NativePicker {
  constructor(page: Page) {
    super(page, PACKAGE_COMMAND);
  }
}
