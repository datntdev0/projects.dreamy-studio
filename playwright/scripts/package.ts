import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { crc32 } from 'node:zlib';

interface TranslatedChapter {
  chapterContent: string;
  chapterTitle: string;
}

interface ZipEntry {
  data: Buffer;
  name: string;
}

export const NOVEL_PACKAGE = {
  displayName: 'This is the name of novel',
  english: {
    chapterContent: 'this is chapter 1 content',
    chapterTitle: 'This is chapter 1',
  },
  original: {
    chapterContent: '这是第一章的内容',
    chapterTitle: '这是第一章',
    novelTitle: '这是小说的名字',
  },
  vietnamese: {
    chapterContent: 'đây là nội dung chương 1',
    chapterTitle: 'Đây là chương 1',
  },
} as const;

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_ARCHIVE = 0x06054b50;
const ZIP_VERSION = 20;
const UTF8_FLAG = 0x0800;
const STORED_METHOD = 0;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const END_OF_ARCHIVE_SIZE = 22;

export async function writeNovelPackage(
  file: string,
  paragraphs: readonly string[] = [NOVEL_PACKAGE.original.chapterContent],
): Promise<string> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, zipOf(novelEntries(paragraphs)));
  return file;
}

export function novelPackagePath(root: string): string {
  return join(root, 'packages', 'novel.dsnovel');
}

function centralRecord(entry: ZipEntry, offset: number): Buffer {
  const name = Buffer.from(entry.name);
  const record = Buffer.alloc(CENTRAL_HEADER_SIZE);
  record.writeUInt32LE(CENTRAL_HEADER, 0);
  record.writeUInt16LE(ZIP_VERSION, 4);
  record.writeUInt16LE(ZIP_VERSION, 6);
  record.writeUInt16LE(UTF8_FLAG, 8);
  record.writeUInt16LE(STORED_METHOD, 10);
  record.writeUInt32LE(crc32(entry.data), 16);
  record.writeUInt32LE(entry.data.length, 20);
  record.writeUInt32LE(entry.data.length, 24);
  record.writeUInt16LE(name.length, 28);
  record.writeUInt32LE(offset, 42);
  return Buffer.concat([record, name]);
}

function endRecord(count: number, size: number, offset: number): Buffer {
  const record = Buffer.alloc(END_OF_ARCHIVE_SIZE);
  record.writeUInt32LE(END_OF_ARCHIVE, 0);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(size, 12);
  record.writeUInt32LE(offset, 16);
  return record;
}

function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function localRecord(entry: ZipEntry): Buffer {
  const name = Buffer.from(entry.name);
  const record = Buffer.alloc(LOCAL_HEADER_SIZE);
  record.writeUInt32LE(LOCAL_HEADER, 0);
  record.writeUInt16LE(ZIP_VERSION, 4);
  record.writeUInt16LE(UTF8_FLAG, 6);
  record.writeUInt16LE(STORED_METHOD, 8);
  record.writeUInt32LE(crc32(entry.data), 14);
  record.writeUInt32LE(entry.data.length, 18);
  record.writeUInt32LE(entry.data.length, 22);
  record.writeUInt16LE(name.length, 26);
  return Buffer.concat([record, name, entry.data]);
}

function novelEntries(paragraphs: readonly string[]): ZipEntry[] {
  const { original } = NOVEL_PACKAGE;
  const manifest = {
    chapters: [{ file: 'chapters/001.txt', title: original.chapterTitle }],
    formatVersion: 1,
    lang: 'zh',
    name: NOVEL_PACKAGE.displayName,
    title: original.novelTitle,
  };
  return [
    { data: Buffer.from(JSON.stringify(manifest)), name: 'manifest.json' },
    { data: Buffer.from(paragraphs.join('\n')), name: 'chapters/001.txt' },
    translationEntry('en', NOVEL_PACKAGE.english, paragraphs),
    translationEntry('vi', NOVEL_PACKAGE.vietnamese, paragraphs),
  ];
}

function translationEntry(
  dir: string,
  chapter: TranslatedChapter,
  originals: readonly string[],
): ZipEntry {
  const translation = {
    paragraphs: originals.map((original) => ({
      note: '',
      originalHashcheck: hashOf(original),
      text: chapter.chapterContent,
    })),
    title: chapter.chapterTitle,
  };
  return { data: Buffer.from(JSON.stringify(translation)), name: `translation/${dir}/001.json` };
}

function zipOf(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const local = localRecord(entry);
    centrals.push(centralRecord(entry, offset));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  return Buffer.concat([...locals, directory, endRecord(entries.length, directory.length, offset)]);
}
