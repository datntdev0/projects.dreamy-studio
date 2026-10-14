import { DesktopDragDropEvent, DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { DesktopUnlisten } from '@shared/desktop/desktop-ipc.service';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';

export type IpcHandler = (args: Record<string, unknown> | undefined) => unknown;

type MessageListener = (message: unknown) => void;

type DragListener = (event: DesktopDragDropEvent) => void;

export type DragKind = 'enter' | 'over' | 'drop' | 'leave';

interface IpcCall {
  command: string;
  args: Record<string, unknown> | undefined;
}

function noopUnlisten(): void {
  return;
}

export function provideFakeIpc(ipc: FakeIpc): {
  provide: typeof DesktopIpcService;
  useValue: FakeIpc;
} {
  return { provide: DesktopIpcService, useValue: ipc };
}

export class FakeIpc {
  private readonly calls: IpcCall[] = [];
  private readonly dragListeners: DragListener[] = [];
  private readonly handlers = new Map<string, IpcHandler>();
  private readonly listeners: MessageListener[] = [];

  argsOf(command: string): (Record<string, unknown> | undefined)[] {
    return this.calls.filter((call) => call.command === command).map((call) => call.args);
  }

  called(command: string): number {
    return this.calls.filter((call) => call.command === command).length;
  }

  channel(onMessage: MessageListener): { onmessage: MessageListener } {
    this.listeners.push(onMessage);
    return { onmessage: onMessage };
  }

  drag(type: DragKind, paths: string[] = []): void {
    const event = { type, paths } as DesktopDragDropEvent;
    for (const listener of [...this.dragListeners]) {
      listener(event);
    }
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

  mediaUrl(scheme: string, path: string): string {
    return `${scheme}://${path}`;
  }

  on(command: string, handler: IpcHandler): this {
    this.handlers.set(command, handler);
    return this;
  }

  async onDragDrop(handler: DragListener): Promise<DesktopUnlisten> {
    this.dragListeners.push(handler);
    return this.removeDragListener.bind(this, handler);
  }

  async onEvent(): Promise<DesktopUnlisten> {
    return noopUnlisten;
  }

  reply(command: string, value: unknown): this {
    return this.on(command, () => value);
  }

  private removeDragListener(handler: DragListener): void {
    this.dragListeners.splice(this.dragListeners.indexOf(handler), 1);
  }
}
