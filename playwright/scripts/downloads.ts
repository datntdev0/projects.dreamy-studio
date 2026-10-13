import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { claudeShimFile, manifestFile } from './paths.ts';

interface FakeArchive {
  readonly body: Buffer;
  readonly entry?: string;
  readonly file: string;
}

interface ManifestItem {
  id: string;
  entry: string;
  file: string;
  urls: string[];
  sha256: string;
  sha512?: string;
  size: number;
  format: string;
  root: string;
  include: string[];
  packages?: string[];
  variants?: unknown[];
}

interface Manifest {
  items: ManifestItem[];
}

const ARCHIVE_BYTES = 256 * 1024;
const CLAUDE_ENTRY = 'claude.cmd';
const CLAUDE_ITEM_ID = 'claude';
const FAKE_ITEM_IDS = ['python', 'ffmpeg', CLAUDE_ITEM_ID];

export async function startFakeDownloads(directory: string): Promise<FakeDownloads> {
  const archives = new Map<string, FakeArchive>();
  for (const id of FAKE_ITEM_IDS) {
    archives.set(`/${id}.bin`, fakeArchive(id));
  }
  const downloads = new FakeDownloads(archives, join(directory, 'setup.manifest.json'));
  await downloads.listen();
  await writeFile(downloads.manifestFile, await buildManifest(archives, downloads.port));
  return downloads;
}

async function buildManifest(archives: Map<string, FakeArchive>, port: number): Promise<string> {
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as Manifest;
  for (const item of manifest.items.filter(isFakeItem)) {
    Object.assign(item, pointTo(archiveOf(archives, item.id), port));
  }
  return JSON.stringify(manifest, null, 2);
}

function claudeCommand(): Buffer {
  const lines = ['@echo off', `"${process.execPath}" "${claudeShimFile}" %*`];
  return Buffer.from(`${lines.join('\r\n')}\r\n`);
}

function fakeArchive(id: string): FakeArchive {
  const file = `${id}.bin`;
  if (id === CLAUDE_ITEM_ID) {
    return { file, body: claudeCommand(), entry: CLAUDE_ENTRY };
  }
  return { file, body: randomBytes(ARCHIVE_BYTES) };
}

function archiveOf(archives: Map<string, FakeArchive>, id: string): FakeArchive {
  const archive = archives.get(`/${id}.bin`);
  if (archive === undefined) {
    throw new Error(`no fake archive for ${id}`);
  }
  return archive;
}

function isFakeItem(item: ManifestItem): boolean {
  return FAKE_ITEM_IDS.includes(item.id);
}

function pointTo(archive: FakeArchive, port: number): Partial<ManifestItem> {
  return {
    ...(archive.entry === undefined ? {} : { entry: archive.entry }),
    file: archive.file,
    urls: [`http://127.0.0.1:${port}/${archive.file}`],
    sha256: createHash('sha256').update(archive.body).digest('hex'),
    sha512: '',
    size: archive.body.length,
    format: 'raw',
    root: '',
    include: [],
    packages: [],
    variants: [],
  };
}

export class FakeDownloads {
  private readonly opened: Promise<void>;
  private readonly server: Server;
  private open: () => void = () => undefined;

  constructor(
    private readonly archives: Map<string, FakeArchive>,
    readonly manifestFile: string,
  ) {
    this.opened = new Promise<void>((resolve) => {
      this.open = resolve;
    });
    this.server = createServer((request, response) => {
      void this.respond(request, response);
    });
  }

  get port(): number {
    return (this.server.address() as AddressInfo).port;
  }

  async listen(): Promise<void> {
    await new Promise<void>((ready) => this.server.listen(0, '127.0.0.1', ready));
  }

  release(): void {
    this.open();
  }

  async stop(): Promise<void> {
    this.open();
    this.server.closeAllConnections();
    await new Promise<void>((done) => this.server.close(() => done()));
  }

  private async respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const archive = this.archives.get(request.url ?? '');
    if (archive === undefined) {
      response.writeHead(404).end();
      return;
    }
    const half = Math.floor(archive.body.length / 2);
    response.writeHead(200, { 'Content-Length': archive.body.length });
    response.write(archive.body.subarray(0, half));
    await this.opened;
    response.end(archive.body.subarray(half));
  }
}
