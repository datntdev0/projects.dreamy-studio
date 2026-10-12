import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';

export type IpcHandler = (args: Record<string, unknown> | undefined) => unknown;

type MessageListener = (message: unknown) => void;

interface IpcCall {
  command: string;
  args: Record<string, unknown> | undefined;
}

export function provideFakeIpc(ipc: FakeIpc): {
  provide: typeof DesktopIpcService;
  useValue: FakeIpc;
} {
  return { provide: DesktopIpcService, useValue: ipc };
}

export class FakeIpc {
  private readonly calls: IpcCall[] = [];
  private readonly handlers = new Map<string, IpcHandler>();
  private readonly listeners: MessageListener[] = [];

  called(command: string): number {
    return this.calls.filter((call) => call.command === command).length;
  }

  channel(onMessage: MessageListener): { onmessage: MessageListener } {
    this.listeners.push(onMessage);
    return { onmessage: onMessage };
  }

  emit(message: unknown): void {
    this.listeners.at(-1)?.(message);
  }

  fail(command: string, cause: unknown): this {
    return this.on(command, () => {
      throw new DesktopIpcError(command, cause);
    });
  }

  async invoke(command: string, args?: Record<string, unknown>): Promise<unknown> {
    this.calls.push({ command, args });
    const handler = this.handlers.get(command);
    return handler ? handler(args) : null;
  }

  lastArgs(command: string): Record<string, unknown> | undefined {
    return this.calls.filter((call) => call.command === command).at(-1)?.args;
  }

  on(command: string, handler: IpcHandler): this {
    this.handlers.set(command, handler);
    return this;
  }

  reply(command: string, value: unknown): this {
    return this.on(command, () => value);
  }
}
