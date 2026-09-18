import { BrowserHost } from './browser.js';
import { readWorkerOptions } from './cli.js';
import { Dispatcher } from './dispatcher.js';
import { emitLog, emitReady } from './protocol/messages.js';
import { readLines } from './protocol/reader.js';

const options = readWorkerOptions(process.argv.slice(2));
const dispatcher = new Dispatcher(new BrowserHost(options), exitWorker);

process.on('unhandledRejection', logUnhandled);
readLines(dispatcher.handleLine.bind(dispatcher), shutdownWorker);
emitReady();

function shutdownWorker(): void {
  void dispatcher.shutdown();
}

function exitWorker(): void {
  process.exit(0);
}

function logUnhandled(reason: unknown): void {
  const message = reason instanceof Error ? reason.message.split('\n', 1)[0] : String(reason);
  emitLog('error', `Unhandled rejection: ${message}`);
}
